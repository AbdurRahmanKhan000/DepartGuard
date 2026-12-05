# DepartGuard

**Overseas Job Fraud Guard.** A person who has been offered a job abroad enters what the agent told them, and DepartGuard checks it against the public lists of Pakistan's Bureau of Emigration and Overseas Employment and says what it found.

Semester project for Software Engineering. Author: Abdur Rahman Khan.

## What this version does (Increment 1)

- **Official data.** An admin saves the pages of the Bureau's list of licensed overseas employment promoters in a browser (Ctrl+S, "Webpage, HTML only") and uploads them, many files at once. DepartGuard reads each row, stores it, updates records that changed, keeps the old values in a history, rejects files and rows it cannot read with the reason, and keeps a record of every import.
- **Accounts and roles.** Create an account with a phone number or an email address, a password and a home district. Sign in and out. Roles: worker / family, returnee / mentor, moderator, analyst, admin. Every function is checked against the role on the server.
- **Check an offer.** Anyone, with or without an account, enters the offer. DepartGuard finds the licence by its number, lists the closest licensed names, flags a name that copies a licensed one, shows the licence's status and expiry date, compares the name, phone and city with the official record, and shows the date of the data it used.

This version reports **findings only**. The overall verdict, the permission and money checks, uploads, evidence packs, reports and alerts come in later increments.

DepartGuard works from a stored copy of the Bureau's public lists. It does not read the Bureau's website by itself and it is not run by the Bureau.

## Run it on your computer

Needs Node.js 24.

```
npm install
npm run dev
```

Open http://localhost:3000. With no database address set, DepartGuard keeps its data in a built-in local database in the `.data` folder.

To make the first admin account, copy `.env.example` to `.env.local`, fill in `ADMIN_SIGN_IN_NAME` and `ADMIN_PASSWORD`, and run `npm run admin:create`. After that, `npm run db:seed-demo` loads invented sample agents so there is something to check (for trying out only).

## Settings (environment variables)

| Name | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | on a hosted site | Connection string of the Postgres database. Empty = built-in local database. |
| `PGLITE_DATA_DIR` | no | Folder of the built-in local database. Default `.data/pglite`. |
| `ADMIN_SIGN_IN_NAME`, `ADMIN_PASSWORD`, `ADMIN_DISTRICT` | once | Used only by `npm run admin:create` for the first admin. |

Never commit real values. `.env.example` lists the names only.

## Putting it on a hosted Postgres (for example Supabase) and Vercel

1. Set `DATABASE_URL` to the database's connection string.
2. Run `npm run db:migrate` once (and again after every update that adds a file to `db/migrations`).
3. Run `npm run admin:create` once.
4. Vercel: framework Next.js, build command `npm run build`, install command `npm install`, Node.js 24, and the one environment variable `DATABASE_URL`. The built-in local database is for a computer and for tests only; a hosted site must have `DATABASE_URL`.

## Tests

```
npm test               # unit and component tests
npm run test:nfr       # measured checks at service level
npm run build && npx playwright install chromium && npm run test:system   # the running system in a browser
```

Every test case writes its input, expected result, actual result and pass/fail to `reports/cases/`. The same tests run on GitHub on every push (`.github/workflows/ci.yml`).

All agents in `tests/fixtures` are invented. No real Bureau data is kept in this repository.

## Folders

| Folder | What is in it |
|---|---|
| `db/migrations` | The database schema and reference lists, as plain SQL |
| `src/domain` | Small pure rules: licence numbers, phone numbers, dates, name closeness |
| `src/importer` | Reads a saved Bureau page into rows |
| `src/engine` | The checking engine: one small module per check, run one after another. No database, no web code, no AI |
| `src/data` | Database access |
| `src/services` | Import, accounts and roles, the offer check |
| `src/web`, `src/app`, `src/components` | The web application |
| `scripts` | Set-up commands |
| `tests` | Unit, component, measured and system tests, with their fixtures |

## Licence

GPL-3.0. See `LICENSE`.
