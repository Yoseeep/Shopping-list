-- How each person looks in each group: nickname, and an emoji or a photo. Without a row, the name of the account and its initial.
CREATE TABLE profiles (
  family_id TEXT NOT NULL, user_id TEXT NOT NULL, name TEXT, emoji TEXT NOT NULL DEFAULT '', photo_id TEXT UNIQUE, mime TEXT, data BLOB,
  PRIMARY KEY (family_id, user_id),
  FOREIGN KEY (family_id, user_id) REFERENCES members(family_id, user_id) ON DELETE CASCADE
);
-- What the admin of a group has put in place of someone's own name or face, only there. NULL leaves their own.
-- It does not hang from members, so that leaving and coming back does not undo it.
CREATE TABLE overrides (
  family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT, face TEXT, PRIMARY KEY (family_id, user_id)
);
CREATE INDEX overrides_user ON overrides(user_id);
