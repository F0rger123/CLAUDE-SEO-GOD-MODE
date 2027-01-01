-- SEO God Mode sync, on Cloudflare D1. One "space" is everything filed under one sync code (only its SHA-256 is kept).
-- clock: a per-space counter in milliseconds that only goes up. Every saved row gets the next value, so a device that
-- asks "what changed since X" can't miss a row, whatever order two devices saved in.
CREATE TABLE spaces (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hash TEXT NOT NULL UNIQUE,
  clock INTEGER NOT NULL DEFAULT 0,
  seen INTEGER NOT NULL,
  sites INTEGER NOT NULL DEFAULT 0,
  sites_all INTEGER NOT NULL DEFAULT 0,
  data INTEGER NOT NULL DEFAULT 0,
  data_all INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX spaces_seen ON spaces (seen);

-- Codes that were changed for a new one. They can't be used again.
CREATE TABLE retired (hash TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;

CREATE TABLE sites (
  space INTEGER NOT NULL, origin TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL, competitor_of TEXT,
  keywords TEXT NOT NULL, added_at TEXT NOT NULL, deleted_at TEXT, clock INTEGER NOT NULL, bytes INTEGER NOT NULL,
  PRIMARY KEY (space, origin)
);
CREATE INDEX sites_clock ON sites (space, clock);

-- value: JSON text, or "gz:" and base64 of it gzipped. The server never looks inside.
CREATE TABLE data (
  space INTEGER NOT NULL, key TEXT NOT NULL, deleted_at TEXT, clock INTEGER NOT NULL, bytes INTEGER NOT NULL, value TEXT,
  PRIMARY KEY (space, key)
);
CREATE INDEX data_clock ON data (space, clock, bytes);

-- Optional accounts: they only remember a sync code. proof: a hash of what the device derives from the password (the
-- password itself is never sent). box: the sync code, encrypted on the device with the password.
CREATE TABLE accounts (
  name TEXT PRIMARY KEY, salt TEXT NOT NULL, proof TEXT NOT NULL, box TEXT NOT NULL, space INTEGER NOT NULL,
  failed INTEGER NOT NULL DEFAULT 0, lockouts INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX accounts_space ON accounts (space);

-- Running totals per space, so a save doesn't have to count everything.
CREATE TRIGGER sites_in AFTER INSERT ON sites BEGIN
  UPDATE spaces SET sites = sites + (NEW.deleted_at IS NULL), sites_all = sites_all + 1, bytes = bytes + NEW.bytes WHERE id = NEW.space; END;
CREATE TRIGGER sites_up AFTER UPDATE ON sites BEGIN
  UPDATE spaces SET sites = sites + (NEW.deleted_at IS NULL) - (OLD.deleted_at IS NULL), bytes = bytes + NEW.bytes - OLD.bytes WHERE id = NEW.space; END;
CREATE TRIGGER sites_out AFTER DELETE ON sites BEGIN
  UPDATE spaces SET sites = sites - (OLD.deleted_at IS NULL), sites_all = sites_all - 1, bytes = bytes - OLD.bytes WHERE id = OLD.space; END;
CREATE TRIGGER data_in AFTER INSERT ON data BEGIN
  UPDATE spaces SET data = data + (NEW.value IS NOT NULL), data_all = data_all + 1, bytes = bytes + NEW.bytes WHERE id = NEW.space; END;
CREATE TRIGGER data_up AFTER UPDATE ON data BEGIN
  UPDATE spaces SET data = data + (NEW.value IS NOT NULL) - (OLD.value IS NOT NULL), bytes = bytes + NEW.bytes - OLD.bytes WHERE id = NEW.space; END;
CREATE TRIGGER data_out AFTER DELETE ON data BEGIN
  UPDATE spaces SET data = data - (OLD.value IS NOT NULL), data_all = data_all - 1, bytes = bytes - OLD.bytes WHERE id = OLD.space; END;
