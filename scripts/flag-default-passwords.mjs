// Flags accounts whose password is one of the repository's published seed
// passwords, so they must choose a new one at their next sign-in.
// Passwords are not changed and nobody is signed out.
//
//   node --env-file=.env scripts/flag-default-passwords.mjs            (dry run)
//   node --env-file=.env scripts/flag-default-passwords.mjs --apply
import bcrypt from "bcryptjs";
import pg from "pg";

const knownDefaultPasswords = ["Admin123!", "Manager123!", "Doctor123!", "Receptionist123!", "Nurse123!"];
const apply = process.argv.includes("--apply");
const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
if (!connectionString) throw new Error("DIRECT_URL or DATABASE_URL is required.");

const client = new pg.Client({ connectionString });
await client.connect();
try {
  console.log(`Database: ${new URL(connectionString).hostname}${apply ? "" : " (dry run; pass --apply to save)"}`);
  const { rows } = await client.query(`SELECT "id", "username", "passwordHash", "mustChangePassword" FROM "User" ORDER BY "username"`);
  const flagged = [];
  for (const user of rows) {
    for (const password of knownDefaultPasswords) {
      if (await bcrypt.compare(password, user.passwordHash)) {
        flagged.push(user);
        break;
      }
    }
  }
  for (const user of flagged) console.log(`  ${user.username}: uses a published seed password${user.mustChangePassword ? " (already flagged)" : ""}`);
  if (flagged.length === 0) console.log("  No account uses a published seed password.");
  if (apply && flagged.length > 0) {
    const result = await client.query(`UPDATE "User" SET "mustChangePassword" = true WHERE "id" = ANY($1)`, [flagged.map((user) => user.id)]);
    console.log(`Flagged ${result.rowCount} account(s).`);
  }
} finally {
  await client.end();
}
