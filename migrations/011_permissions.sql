-- Admins manage accounts, categories, types, tags and maintenance; members work with documents.
-- Everyone who has an account today becomes an admin, so nothing changes until an admin changes it.
ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'));
UPDATE users SET role = 'admin';

-- The documents of a restricted category exist only for admins and the people on its list.
ALTER TABLE categories ADD COLUMN is_restricted INTEGER NOT NULL DEFAULT 0 CHECK (is_restricted IN (0, 1));
CREATE TABLE category_members (
  category_id TEXT NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (category_id, user_id)
);
