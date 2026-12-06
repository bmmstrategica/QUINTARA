-- Passwords: members, guests and applicants may add one and sign in with their email address and password instead
-- of a code by email. Only a scrypt hash is kept. Ten wrong passwords in a row pause password sign-in for that
-- account for fifteen minutes (a code by email still works).
ALTER TABLE users ADD COLUMN password_hash TEXT;
ALTER TABLE users ADD COLUMN password_set_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN password_failed INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN password_locked_until TIMESTAMPTZ;
