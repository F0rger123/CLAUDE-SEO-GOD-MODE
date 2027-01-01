-- Extra keys for a space, for the owner's own computer (sync-server/link-owner.mjs). Only someone who can write to this
-- database can add one. A linked key reads and saves rows; it can't change the sync code or make an account.
CREATE TABLE links (hash TEXT PRIMARY KEY, space INTEGER NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID;
CREATE INDEX links_space ON links (space);
