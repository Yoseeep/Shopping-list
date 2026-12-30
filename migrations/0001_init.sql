CREATE TABLE users (
  id TEXT PRIMARY KEY, google_sub TEXT NOT NULL UNIQUE, name TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_exp ON sessions(expires_at);
CREATE TABLE families (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL
);
CREATE TABLE members (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('admin','member')), joined_at INTEGER NOT NULL,
  PRIMARY KEY (family_id, user_id)
);
CREATE INDEX members_user ON members(user_id);
CREATE TABLE invites (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE, created_by TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at INTEGER NOT NULL, uses INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL
);
CREATE INDEX invites_family ON invites(family_id);
CREATE TABLE photos (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  mime TEXT NOT NULL, data BLOB NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX photos_family ON photos(family_id);
CREATE TABLE products (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  name TEXT NOT NULL, norm TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  catalog_id TEXT NOT NULL DEFAULT '', catalog_photo TEXT NOT NULL DEFAULT '',
  photo_id TEXT REFERENCES photos(id) ON DELETE SET NULL,
  times INTEGER NOT NULL DEFAULT 0, last_used INTEGER NOT NULL
);
CREATE UNIQUE INDEX products_key ON products(family_id, catalog_id, norm);
CREATE INDEX products_photo ON products(photo_id);
CREATE TABLE prices (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  store TEXT NOT NULL, cents INTEGER, place TEXT NOT NULL DEFAULT '', updated_at INTEGER NOT NULL,
  PRIMARY KEY (product_id, store)
);
CREATE TABLE items (
  id TEXT PRIMARY KEY, family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL, added_at INTEGER NOT NULL, done_at INTEGER, done_by TEXT
);
CREATE UNIQUE INDEX items_open ON items(family_id, product_id, user_id) WHERE done_at IS NULL;
CREATE INDEX items_family ON items(family_id, done_at);
CREATE INDEX items_product ON items(product_id);
CREATE INDEX items_user ON items(user_id);
CREATE TABLE catalog (
  category TEXT PRIMARY KEY, rows TEXT NOT NULL DEFAULT '', checked_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0
);
INSERT INTO catalog (category) VALUES ('index');
