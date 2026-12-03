# Production server and Windows client

## Databases and environment files

| Neon branch   | Used by                                      | Connection settings in |
| ------------- | -------------------------------------------- | ---------------------- |
| `production`  | Vercel production, production migrations     | Vercel env, `.env.production-db` |
| `development` | `npm run dev`, Prisma CLI, integration tests | `.env`, `.env.local`   |

`.env` and `.env.local` point at the `development` branch, so local work and
`npx prisma migrate deploy` never touch production. `.env.production-db` holds
only the production `DATABASE_URL`/`DIRECT_URL`. Neither Next.js nor Prisma loads
it automatically. It is read only by these explicit scripts:

- `npm run db:status:production`: show pending production migrations
- `npm run db:deploy:production`: apply them
- `npm run db:flag-default-passwords:production -- --apply`: see below

All `.env*` files are git-ignored. On PowerShell, if `npm`/`npx` are blocked by
the execution policy, call `npm.cmd`/`npx.cmd`.

`npm run db:seed` deletes every table before inserting demo data. It refuses to
run on a branch marked production and requires
`SEED_CONFIRM_HOST=<database host>`. Seeded passwords come from
`SEED_ADMIN_PASSWORD` etc. or are generated and printed, and must be changed at
first sign-in.

## Sign-in protection and passwords

- Five wrong passwords for one username within 15 minutes lock that username
  for 15 minutes, even with the right password. Thirty failures from one client
  address lock that address. Counters are in the `AuthThrottle` table, so all
  Vercel instances share them. To unlock someone early, delete their
  `login-user:<username>` row.
- Unknown users, inactive users and wrong passwords all get the same message.
- `User.mustChangePassword` blocks every page and API except `/change-password`
  until the user picks a new password. Every password the staff registry sets is
  temporary and sets this flag.
- `scripts/flag-default-passwords.mjs` flags accounts that still use a password
  published in this repository (`Admin123!`, `Manager123!` and so on). It only
  sets the flag; nobody is signed out and no password changes. Run without
  `--apply` first to see which accounts it would flag.

## Integration tests

Start a server against the `development` branch with a test `JWT_SECRET`, then:

```bash
STAFF_TEST_DATABASE_URL=<development DIRECT_URL> STAFF_TEST_DATABASE_HOST=<its host> \
ATTENDANCE_TEST_DATABASE_URL=<same> ATTENDANCE_TEST_DATABASE_HOST=<same host> \
STAFF_TEST_BASE_URL=http://localhost:3201 ATTENDANCE_TEST_BASE_URL=http://localhost:3201 \
npm run test:integration
```

The suites create their own fixtures and remove them afterwards.

## Vercel production

The Vercel deployment uses `vercel.json` to run Functions in Singapore (`sin1`),
alongside the existing Neon database in `ap-southeast-1`. Deploy from this source
with `vercel deploy --prod`; changing the region requires a new deployment.
Keep `DATABASE_URL` and `JWT_SECRET` in the project's production environment.
`.vercelignore` excludes local environment files and Windows release artifacts.

`npm run build` regenerates Prisma Client with the `relationJoins` feature.
Before deploying this version, apply the pending migrations with
`npx prisma migrate deploy` using the server's direct database connection.
It adds staff types, optional staff phone numbers and a session version for
revoking old logins. Existing users retain their current roles and logins.
Test the migration on an isolated database branch before production deployment.
Run `npm test`, `npm run lint`, and `npm run build` before deployment.

The staff registry at `/doctors` now manages all users. Custom staff types use
one of the Admin, Manager, Doctor or Nurse permission profiles. Type profiles
are fixed after creation; reassign a user to change their access. An admin cannot
edit, disable or delete their own account. Users with clinical or audit history
must have access disabled instead of being deleted. Role, username, password and
access changes revoke old sessions; users must sign in again.

Nurse is a separate login-only role. Nurses land on `/nurse` and cannot access
appointments, patients, payments, staff administration or the appointment event
stream. The nurse migrations commit the enum addition separately, then convert
the existing `Сувилагч` type and its assigned users to `NURSE`, revoking their old
sessions. Clinical history is preserved. No new nurse account is seeded.

For the staff API integration check, start a local server against an isolated
branch with the migration applied and a test `JWT_SECRET`. Set
`STAFF_TEST_DATABASE_URL` to that same branch, `STAFF_TEST_DATABASE_HOST` to its
hostname, and optionally `STAFF_TEST_BASE_URL` (default `http://localhost:3100`).
Run `npx tsx tests/staff-api.integration.mts`. The check creates temporary staff,
exercises authorization and session revocation, and removes its fixtures.

Migration `20261130000000_add_appointment_cancellation` adds two nullable
columns (`cancellationReason`, `cancelledAt`) to `Appointment`. Apply it with
`npx prisma migrate deploy` before deploying the code that cancels with a reason.

Migrations `20261201000000_add_auth_throttle` (new table) and
`20261201010000_add_must_change_password` (new column, default false) are
additive. Apply them with `npm run db:deploy:production` before deploying this
code.

New bookings last 30 minutes (`defaultSlotMinutes` in `src/lib/slots.ts`);
services have no duration. Admins manage services at `/services`. Deactivating a service hides it from booking; existing
bookings keep their times and prices.

Migration `20261203000000_remove_department` drops the `Department` table and
`Service.departmentId`. Services that belonged to an inactive department are
marked inactive first. Apply it with `npm run db:deploy:production` before
deploying this code. Service names must now be unique across the whole catalog.

Migration `20261203010000_remove_service_duration` drops `Service.durationMin`.
Existing appointments keep their start and end times. Apply it together with the
previous migration before deploying this code.

Bookings, reschedules and doctor follow-ups are checked against the doctor's
weekly hours at `/schedule`. A doctor with no schedule rows at all is not
restricted; once a schedule is saved, days without hours are stored as days off.
Review each doctor's hours there after deploying: the seeded schedules cover
only two weekdays per doctor and would otherwise block bookings on other days.

Realtime appointment updates use Postgres `LISTEN/NOTIFY`, so they reach every
Vercel instance. Set `DIRECT_URL` to the **unpooled** Neon connection string in
the production environment: `LISTEN` does not work through the transaction-mode
pooler. Without it the server derives one by removing `-pooler` from
`DATABASE_URL`. Each instance holds one listening connection while a browser has
the stream open and releases it 30 seconds after the last one closes.

## Architecture

`DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET`, Prisma Client, and the Next.js API run **only** on one long-lived Node.js production server. The Windows installer is an Electron browser shell; it contains no database credential and no Prisma code.

The appointment event stream is Server-Sent Events (SSE) backed by Postgres `LISTEN/NOTIFY` (`src/lib/appointment-events.ts`), so any number of server processes or replicas can run. A stream ends itself after about 4.5 minutes (under the 300-second `maxDuration`) or when its database connection drops; the browser reconnects within 3 seconds and refetches what it shows, so changes made while it was disconnected are not lost.

## Deploy the server

1. On the production server, set the values from `.env.production.example` in the host's protected environment. `.env.production.example` is only a template and is **not** loaded by the running server. `JWT_SECRET` must be a long random value, must stay unchanged across restarts, and must be identical on every server instance. Do not copy this file to a Windows client.
2. Install production dependencies, generate Prisma Client, and create the self-contained Node artifact:

   ```powershell
   npm ci
   npm run server:bundle
   ```

3. Deploy the contents of `.next/standalone` to the server. It includes Next's traced dependencies and Prisma Client/native engine. Run it with `NODE_ENV=production`, `HOSTNAME=127.0.0.1`, and a private `PORT`, for example:

   ```powershell
   $env:NODE_ENV="production"
   $env:HOSTNAME="127.0.0.1"
   $env:PORT="3000"
   node server.js
   ```

4. Put Nginx, IIS, or another TLS reverse proxy in front of that private port. Expose only a stable HTTPS address such as `https://appointments.kidokids.mn`. The proxy must not buffer `/api/events/appointments`; preserve `Connection: keep-alive` and the `X-Accel-Buffering: no` response header.
5. Confirm `https://YOUR-HOST/api/health` responds with `{"status":"ok"}` from a different network. This confirms the reachable API, database connection, and required auth configuration. A missing `JWT_SECRET` now makes this endpoint return 503 instead of allowing a broken login deployment to pass its health check.

## Build the Windows installer

1. Set the actual HTTPS address in `desktop/app-config.json`:

   ```json
   { "serverUrl": "https://appointments.kidokids.mn" }
   ```

2. On a Windows build machine:

   ```powershell
   npm ci
   npm run desktop:build
   ```

3. Distribute the generated NSIS installer from `release-desktop/`. Each installed client opens the same HTTPS server, so session cookies, API calls, and the realtime SSE stream all use the central server.

Do not add database credentials or a Prisma Client to the desktop installer: doing so would allow every installed computer to connect directly to the production database.
