-- SEO God Mode sync hardening. Builds on 20261029000000_sync_codes.sql and 20261031000000_general_sites.sql.
--
-- THIS MIGRATION MUST BE APPLIED to the sync server before the new extension/app features work (older clients keep
-- working without it, and keep working after it). Apply it one of two ways:
--   * Supabase dashboard: SQL Editor -> New query -> paste this whole file -> Run; or
--   * Supabase CLI, from the repo root: supabase db push
-- Safe to run again.
--
-- What it adds:
--   1. Changing a sync code: public.sgm_rotate_code(old, new) moves a space's rows to the new code and retires the old
--      one, so a code that leaked stops working. Every function refuses a retired code (hint SGM_CODE_RETIRED).
--   2. Limits per sync code: 500 live tracked sites, 5,000 live data rows and 25 MB in total (plus a cap on deleted-row
--      markers). A push that would go over is refused with hint SGM_SPACE_FULL; pushes that shrink a space always work.
--      private.sgm_cleanup_stale() deletes spaces nobody has used for 180 days. It runs daily via pg_cron when that
--      extension is on; otherwise run "select private.sgm_cleanup_stale();" in the SQL Editor now and then.
--   3. Accounts: each lockout in a row doubles the wait (15 min, 30 min, 1 h ... up to 24 h). A wrong username, a wrong
--      password and a locked account all get the same answer. The saved sync code is encrypted with the account's
--      password (pgcrypto pgp_sym_encrypt); accounts made before this are encrypted the next time they sign in.

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------------------------------- bookkeeping
-- When each space (code hash) was last used, so unused ones can be cleaned up. Written at most once a day per space.
create table if not exists private.sgm_spaces (
  space text primary key,
  last_seen timestamptz not null default now()
);
-- Codes that were replaced by sgm_rotate_code. They can never be used again.
create table if not exists private.sgm_retired (
  space text primary key,
  retired_at timestamptz not null default now()
);
revoke all on private.sgm_spaces, private.sgm_retired from public, anon, authenticated;

insert into private.sgm_spaces (space, last_seen)
select space, max(m) from (
  select space, max(updated_at) m from public.sync_sites group by space
  union all
  select space, max(updated_at) m from public.sync_data group by space
) x group by space
on conflict (space) do nothing;

-- The code, checked and hashed (same hashing as before: SHA-256 of the cleaned code), and refused if it was retired.
create or replace function private.sgm_space(p_code text) returns text
language plpgsql stable set search_path = '' as $$
declare
  v text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
  h text;
begin
  if v !~ '^[0-9A-HJKMNP-TV-Z]{20}$' then raise exception 'That sync code is not valid' using errcode = '22023'; end if;
  h := encode(extensions.digest(v, 'sha256'), 'hex');
  if exists (select 1 from private.sgm_retired r where r.space = h) then
    raise exception 'This sync code was replaced by a new one. Enter the new code (or sign in) on this device.'
      using errcode = '22023', hint = 'SGM_CODE_RETIRED';
  end if;
  return h;
end $$;

create or replace function private.sgm_touch(s text) returns void
language sql volatile set search_path = '' as $$
  insert into private.sgm_spaces as t (space, last_seen) values (s, now())
  on conflict (space) do update set last_seen = excluded.last_seen where t.last_seen < now() - interval '1 day';
$$;

-- ---------------------------------------------------------------------------------------------------- limits
-- How much a space holds. bytes counts the stored (compressed) size of values plus keys and site text.
create or replace function private.sgm_usage(s text) returns jsonb
language sql volatile set search_path = '' as $$
  select jsonb_build_object(
    'sites',     (select count(*) from public.sync_sites t where t.space = s and t.deleted_at is null),
    'sites_all', (select count(*) from public.sync_sites t where t.space = s),
    'data',      (select count(*) from public.sync_data t where t.space = s and t.deleted_at is null and t.value is not null),
    'data_all',  (select count(*) from public.sync_data t where t.space = s),
    'bytes',     coalesce((select sum(coalesce(pg_column_size(t.keywords), 0) + length(t.origin) + length(t.name) + coalesce(length(t.competitor_of), 0))
                             from public.sync_sites t where t.space = s), 0)
               + coalesce((select sum(coalesce(pg_column_size(t.value), 0) + length(t.key)) from public.sync_data t where t.space = s), 0));
$$;

-- Refuse a push that left the space over a limit and bigger than it was (b = usage before the push). Raising rolls the
-- push back. The client reads hint SGM_SPACE_FULL; detail says which limit: sites, data or bytes.
create or replace function private.sgm_guard(s text, b jsonb) returns void
language plpgsql volatile set search_path = '' as $$
declare a jsonb := private.sgm_usage(s);
  grew_sites boolean := (a->>'sites')::bigint > (b->>'sites')::bigint or (a->>'sites_all')::bigint > (b->>'sites_all')::bigint;
  grew_data boolean := (a->>'data')::bigint > (b->>'data')::bigint or (a->>'data_all')::bigint > (b->>'data_all')::bigint;
begin
  if grew_sites and ((a->>'sites')::bigint > 500 or (a->>'sites_all')::bigint > 2000) then
    raise exception 'Sync space full: one sync code can hold up to 500 tracked sites. Remove some, then sync again.'
      using errcode = '54000', hint = 'SGM_SPACE_FULL', detail = 'sites';
  end if;
  if grew_data and ((a->>'data')::bigint > 5000 or (a->>'data_all')::bigint > 20000) then
    raise exception 'Sync space full: one sync code can hold up to 5,000 saved items. Remove some sites or old reports, then sync again.'
      using errcode = '54000', hint = 'SGM_SPACE_FULL', detail = 'data';
  end if;
  if (a->>'bytes')::bigint > 25 * 1024 * 1024 and (a->>'bytes')::bigint > (b->>'bytes')::bigint then
    raise exception 'Sync space full: one sync code can hold up to 25 MB. Remove some sites or old scans, then sync again.'
      using errcode = '54000', hint = 'SGM_SPACE_FULL', detail = 'bytes';
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------- sync functions
-- Same signatures and answers as before; they now also note the space as used, and the pushes enforce the limits.
-- sgm_pull becomes volatile (it writes the last-used date).
create or replace function public.sgm_pull(p_code text, p_table text, p_since timestamptz) returns jsonb
language plpgsql volatile security definer set search_path = '' as $$
declare s text := private.sgm_space(p_code);
begin
  perform private.sgm_touch(s);
  if p_table = 'sites' then
    return coalesce((select jsonb_agg(to_jsonb(r) - 'space' order by r.updated_at)
      from (select * from public.sync_sites where space = s and updated_at > p_since order by updated_at limit 500) r), '[]'::jsonb);
  elsif p_table = 'data' then
    return coalesce((select jsonb_agg(to_jsonb(r) - 'space' order by r.updated_at)
      from (select * from public.sync_data where space = s and updated_at > p_since order by updated_at limit 500) r), '[]'::jsonb);
  end if;
  raise exception 'Unknown table' using errcode = '22023';
end $$;

create or replace function public.sgm_push_sites(p_code text, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s text := private.sgm_space(p_code); b jsonb;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 200 then raise exception 'Send 1 to 200 rows' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('sgm:' || s));
  b := private.sgm_usage(s);
  insert into public.sync_sites as t (space, origin, name, role, competitor_of, keywords, added_at, deleted_at, updated_at)
  select s, r.origin, coalesce(r.name, ''), coalesce(r.role, 'mine'), r.competitor_of, coalesce(r.keywords, '{}'), coalesce(r.added_at, now()), r.deleted_at, clock_timestamp()
  from jsonb_to_recordset(p_rows) as r(origin text, name text, role text, competitor_of text, keywords text[], added_at timestamptz, deleted_at timestamptz)
  on conflict (space, origin) do update set name = excluded.name, role = excluded.role, competitor_of = excluded.competitor_of,
    keywords = excluded.keywords, added_at = excluded.added_at, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  perform private.sgm_guard(s, b);
  perform private.sgm_touch(s);
end $$;

create or replace function public.sgm_push_data(p_code text, p_rows jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare s text := private.sgm_space(p_code); b jsonb;
begin
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 50 then raise exception 'Send 1 to 50 rows' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('sgm:' || s));
  b := private.sgm_usage(s);
  insert into public.sync_data as t (space, key, value, deleted_at, updated_at)
  select s, r.key, r.value, r.deleted_at, clock_timestamp()
  from jsonb_to_recordset(p_rows) as r(key text, value jsonb, deleted_at timestamptz)
  on conflict (space, key) do update set value = excluded.value, deleted_at = excluded.deleted_at, updated_at = excluded.updated_at;
  perform private.sgm_guard(s, b);
  perform private.sgm_touch(s);
end $$;

-- ---------------------------------------------------------------------------------------------------- accounts
-- code_enc: the sync code encrypted with the account's password. code (plain) is only left on accounts that haven't
-- signed in since this migration; it is cleared the next time they do. space: the code's hash, so a code change can
-- find the accounts that hold it. lockouts: lockouts in a row, for the doubling wait.
alter table private.sgm_accounts add column if not exists code_enc bytea;
alter table private.sgm_accounts add column if not exists space text;
alter table private.sgm_accounts add column if not exists lockouts int not null default 0;
alter table private.sgm_accounts alter column code drop not null;
update private.sgm_accounts set space = encode(extensions.digest(code, 'sha256'), 'hex') where space is null and code is not null;
create index if not exists sgm_accounts_space_idx on private.sgm_accounts (space);
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'sgm_accounts_has_code' and conrelid = 'private.sgm_accounts'::regclass) then
    alter table private.sgm_accounts add constraint sgm_accounts_has_code check (code is not null or code_enc is not null);
  end if;
end $$;

-- Same signature and answers as before ({"code": ...} or {"error": ...}). Every sign-in failure (no such user, wrong
-- password, locked) returns the same words and costs the same bcrypt work, so it can't tell which usernames exist.
create or replace function public.sgm_account(p_name text, p_password text, p_create boolean, p_code text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  n text := lower(btrim(coalesce(p_name, '')));
  a private.sgm_accounts;
  s text;
  c text;
  bad constant text := 'Wrong username or password. After 10 wrong tries in a row, sign-in waits a while (15 minutes, longer each time).';
begin
  if n !~ '^[a-z0-9._@-]{3,60}$' then return jsonb_build_object('error', 'Pick a username of 3 to 60 letters, numbers, dots, dashes or underscores.'); end if;
  if length(coalesce(p_password, '')) < 8 or length(p_password) > 72 then return jsonb_build_object('error', 'Use a password of 8 to 72 characters.'); end if;
  if p_create then
    s := private.sgm_space(p_code);
    if exists (select 1 from private.sgm_accounts where name = n) then return jsonb_build_object('error', 'That username is taken. Pick another, or sign in.'); end if;
    c := upper(regexp_replace(p_code, '[^0-9A-Za-z]', '', 'g'));
    insert into private.sgm_accounts (name, pw, code, code_enc, space)
      values (n, extensions.crypt(p_password, extensions.gen_salt('bf', 10)), null, extensions.pgp_sym_encrypt(c, p_password), s);
    return jsonb_build_object('code', c);
  end if;
  select * into a from private.sgm_accounts where name = n for update;
  if not found or a.locked_until > now() then
    perform extensions.crypt(p_password, extensions.gen_salt('bf', 10));
    return jsonb_build_object('error', bad);
  end if;
  if a.pw = extensions.crypt(p_password, a.pw) then
    c := case when a.code_enc is not null then extensions.pgp_sym_decrypt(a.code_enc, p_password) else a.code end;
    update private.sgm_accounts set failed = 0, lockouts = 0, locked_until = null, code = null,
      code_enc = coalesce(a.code_enc, extensions.pgp_sym_encrypt(c, p_password)),
      space = coalesce(a.space, encode(extensions.digest(c, 'sha256'), 'hex'))
      where name = n;
    return jsonb_build_object('code', c);
  end if;
  if a.failed + 1 >= 10 then
    update private.sgm_accounts set failed = 0, lockouts = a.lockouts + 1,
      locked_until = now() + least(interval '15 minutes' * power(2, least(a.lockouts, 10)), interval '24 hours')
      where name = n;
  else
    update private.sgm_accounts set failed = a.failed + 1 where name = n;
  end if;
  return jsonb_build_object('error', bad);
end $$;

-- ---------------------------------------------------------------------------------------------------- code change
-- Moves everything filed under p_code to p_new_code (a fresh code the client made) and retires p_code. Rows keep their
-- updated_at, so devices that switch to the new code don't download everything again. Accounts that hold the old code:
-- one not yet encrypted is moved to the new code; an encrypted one needs its username and password (p_name,
-- p_password) to re-encrypt, otherwise the change is refused with hint SGM_ROTATE_SIGN_IN. Returns {"code": new}.
create or replace function public.sgm_rotate_code(p_code text, p_new_code text, p_name text default null, p_password text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s_old text := private.sgm_space(p_code);
  s_new text := private.sgm_space(p_new_code);
  c_new text := upper(regexp_replace(p_new_code, '[^0-9A-Za-z]', '', 'g'));
  n text := lower(btrim(coalesce(p_name, '')));
  a private.sgm_accounts;
  ok_name text;
begin
  if s_old = s_new then raise exception 'The new sync code must be different from the old one.' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtext('sgm:' || s_old));
  perform pg_advisory_xact_lock(hashtext('sgm:' || s_new));
  if exists (select 1 from private.sgm_retired r where r.space = s_old) then
    raise exception 'This sync code was replaced by a new one. Enter the new code (or sign in) on this device.'
      using errcode = '22023', hint = 'SGM_CODE_RETIRED';
  end if;
  if exists (select 1 from public.sync_sites where space = s_new) or exists (select 1 from public.sync_data where space = s_new)
     or exists (select 1 from private.sgm_accounts where space = s_new) then
    raise exception 'That new sync code is already in use. Try again.' using errcode = '22023', hint = 'SGM_CODE_IN_USE';
  end if;
  if n <> '' then
    select * into a from private.sgm_accounts where name = n and space = s_old for update;
    if not found or a.locked_until > now() or a.pw <> extensions.crypt(coalesce(p_password, ''), a.pw) then
      raise exception 'Wrong username or password.' using errcode = '28000', hint = 'SGM_ROTATE_SIGN_IN';
    end if;
    ok_name := n;
  end if;
  if exists (select 1 from private.sgm_accounts where space = s_old and code_enc is not null and name is distinct from ok_name) then
    raise exception 'This sync code is saved in an account. Sign in and enter its password to change the code.'
      using errcode = '28000', hint = 'SGM_ROTATE_SIGN_IN';
  end if;

  update public.sync_sites set space = s_new where space = s_old;
  update public.sync_data set space = s_new where space = s_old;
  delete from private.sgm_spaces where space = s_old;
  insert into private.sgm_spaces (space, last_seen) values (s_new, now()) on conflict (space) do update set last_seen = excluded.last_seen;
  insert into private.sgm_retired (space) values (s_old) on conflict (space) do nothing;
  update private.sgm_accounts set code = c_new, space = s_new where space = s_old and code_enc is null and name is distinct from ok_name;
  if ok_name is not null then
    update private.sgm_accounts set code = null, code_enc = extensions.pgp_sym_encrypt(c_new, p_password), space = s_new where name = ok_name;
  end if;
  return jsonb_build_object('code', c_new);
end $$;

-- ---------------------------------------------------------------------------------------------------- cleanup
-- Deletes the synced rows of every space not used (pulled or pushed) for p_days days (180 by default, never under 30).
-- Accounts are kept. Returns how many spaces were removed. Not callable with the public key.
create or replace function private.sgm_cleanup_stale(p_days int default 180) returns int
language plpgsql set search_path = '' as $$
declare cutoff timestamptz := now() - make_interval(days => greatest(coalesce(p_days, 180), 30)); n int;
begin
  create temporary table if not exists pg_temp.sgm_stale (space text primary key) on commit drop;
  truncate pg_temp.sgm_stale;
  insert into pg_temp.sgm_stale (space)
    select p.space from private.sgm_spaces p where p.last_seen < cutoff
    union
    select x.space from (
      select t.space, max(t.updated_at) m from public.sync_sites t group by t.space
      union all
      select t.space, max(t.updated_at) m from public.sync_data t group by t.space
    ) x where not exists (select 1 from private.sgm_spaces p where p.space = x.space)
    group by x.space having max(x.m) < cutoff;
  delete from public.sync_sites t using pg_temp.sgm_stale z where t.space = z.space;
  delete from public.sync_data t using pg_temp.sgm_stale z where t.space = z.space;
  delete from private.sgm_spaces t using pg_temp.sgm_stale z where t.space = z.space;
  select count(*) into n from pg_temp.sgm_stale;
  return n;
end $$;

-- Daily at 04:23 UTC, only if pg_cron is turned on (Database -> Extensions). Without it, run by hand:
--   select private.sgm_cleanup_stale();
do $$ begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$select cron.schedule('sgm-cleanup-stale', '23 4 * * *', 'select private.sgm_cleanup_stale()')$q$;
  end if;
end $$;

-- ---------------------------------------------------------------------------------------------------- rights
revoke all on function public.sgm_pull(text, text, timestamptz), public.sgm_push_sites(text, jsonb), public.sgm_push_data(text, jsonb),
  public.sgm_account(text, text, boolean, text), public.sgm_rotate_code(text, text, text, text) from public;
grant execute on function public.sgm_pull(text, text, timestamptz), public.sgm_push_sites(text, jsonb), public.sgm_push_data(text, jsonb),
  public.sgm_account(text, text, boolean, text), public.sgm_rotate_code(text, text, text, text) to anon, authenticated;
revoke all on function private.sgm_space(text), private.sgm_touch(text), private.sgm_usage(text), private.sgm_guard(text, jsonb),
  private.sgm_cleanup_stale(int) from public, anon, authenticated;
