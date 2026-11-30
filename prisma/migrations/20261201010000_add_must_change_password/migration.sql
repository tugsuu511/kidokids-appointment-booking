-- Existing accounts are not flagged here: a bcrypt hash cannot be checked in SQL.
-- Run scripts/flag-default-passwords.mjs to flag accounts still using seed passwords.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
