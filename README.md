# DepartGuard

**Overseas Job Fraud Guard.** A person who has been offered a job abroad enters what the agent told them, and DepartGuard checks it against the public lists of Pakistan's Bureau of Emigration and Overseas Employment and says what it found.

Semester project for Software Engineering. Author: Abdur Rahman Khan.

## What this version does (Increments 1 and 2)

- **Official data.** An admin saves the pages of the Bureau's list of licensed overseas employment promoters in a browser (Ctrl+S, "Webpage, HTML only") and uploads them, many files at once. DepartGuard reads each row, stores it, updates records that changed, keeps the old values in a history, rejects files and rows it cannot read with the reason, and keeps a record of every import.
- **Accounts and roles.** Create an account with a phone number or an email address, a password and a home district. Sign in and out. Roles: worker / family, returnee / mentor, moderator, analyst, admin. Every function is checked against the role on the server.
- **Check an offer.** Anyone, with or without an account, enters the offer. DepartGuard finds the licence by its number, lists the closest licensed names, flags a name that copies a licensed one, shows the licence's status and expiry date, compares the name, phone and city with the official record, and shows the date of the data it used.

- **Permission check.** The admin uploads saved pages of the Bureau's list of approved foreign jobs in the same way (pages of both lists can go in one upload; each file is recognised by its table). DepartGuard looks the permission number up, checks that the permission belongs to the same licence as the agent, and compares the promised country, job and salary with it.
- **Money check.** The legal fees are stored settings with the date they were last confirmed. DepartGuard works out how much more than the legal fees is being asked, flags payment to a personal account, to a mobile wallet or in cash without a receipt, and flags money asked for before a permission number is given.
- **Result with reasons.** One result: **Danger**, **Caution** or **No red flags found**. Some findings alone give Danger (no licence found, a licence that is not valid, a likely copy of a licensed name); the others carry points that are added up. The weights and the Danger total are stored settings. Every reason names the official record or the setting it rests on, with its date. Checks that could not be made because a detail was missing are listed. Questions to ask, documents to demand and the Protector of Emigrants office for the district come with every result. An offer direct from an employer skips the agent and permission checks, and the result says so.

The result is worked out by fixed rules from stored data only. No AI takes part in it. It says what the checks found in the stored records; it is not a promise about an offer. Uploads of advertisements, evidence packs, saved cases, reports and alerts come in later increments.

### Stored settings (Increment 2)

| Table | What it holds |
|---|---|
| `legal_fee` | The legal fee items for an offer through an agent, for processing cases and for a direct offer, each with its last-confirmed date and source |
| `scoring_rule` | One row for each flag: its points, or that it alone gives Danger |
| `check_setting` | The Danger total, the points of a flag with no rule, the salary tolerance |
| `guidance_item` | Questions to ask and documents to demand |
| `protector_office`, `district_protector_office` | The Protector of Emigrants offices and the districts each one serves |
| `country_alias` | Other ways people write a country (for example KSA) |

The starting values are in `db/migrations/0004_increment_2_settings.sql`. The fees and the offices are as printed on the Bureau's own pages, saved on 6 December 2026. There is no settings screen yet; an admin changes a value in the database.

DepartGuard works from a stored copy of the Bureau's public lists. It does not read the Bureau's website by itself and it is not run by the Bureau.

## Run it on your computer

Needs Node.js 24.

```
npm install
npm run dev
```

Open http://localhost:3000. With no database address set, DepartGuard keeps its data in a built-in local database in the `.data` folder.

To make the first admin account, copy `.env.example` to `.env.local`, fill in `ADMIN_SIGN_IN_NAME` and `ADMIN_PASSWORD`, and run `npm run admin:create`. After that, `npm run db:seed-demo` loads invented sample agents so there is something to check (for trying out only).

The three set-up commands (`npm run db:migrate`, `npm run admin:create`, `npm run db:seed-demo`) read `.env.local` by themselves. A value already set in the terminal is used first.

## Settings (environment variables)

| Name | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | on a hosted site | Connection string of the Postgres database. Empty = built-in local database. |
| `PGLITE_DATA_DIR` | no | Folder of the built-in local database. Default `.data/pglite`. |
| `ADMIN_SIGN_IN_NAME`, `ADMIN_PASSWORD`, `ADMIN_DISTRICT` | once | Used only by `npm run admin:create` for the first admin. |

Put them in `.env.local` (copied from `.env.example`). The web application and the set-up commands both read that file.

Never commit real values. `.env.example` lists the names only.

## Putting it on a hosted Postgres (for example Supabase) and Vercel

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to the database's connection string. On Supabase use the **Session pooler** string from the Connect button (the user in it looks like `postgres.abcdefgh`, not plain `postgres`). Replace `[YOUR-PASSWORD]` with the database password, without the square brackets. A password of letters and numbers only avoids trouble with signs such as `@`, `#`, `/`, `:` and `?`.
2. Run `npm run db:migrate` once, and again after every update that adds a file to `db/migrations`.
3. Fill in `ADMIN_SIGN_IN_NAME`, `ADMIN_PASSWORD` and `ADMIN_DISTRICT` in `.env.local` and run `npm run admin:create` once.
4. Vercel: framework Next.js, build command `npm run build`, install command `npm install`, Node.js 24, and the one environment variable `DATABASE_URL` (the same Session pooler string). The built-in local database is for a computer and for tests only; a hosted site must have `DATABASE_URL`.
5. For speed, keep the Vercel function region (Project Settings, Functions) close to the region of the database.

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
| `src/importer` | Reads a saved Bureau page (licence list or foreign jobs) into rows |
| `src/engine` | The checking engine: one small module per check, run one after another. No database, no web code, no AI |
| `src/data` | Database access |
| `src/services` | Import, accounts and roles, the offer check |
| `src/web`, `src/app`, `src/components` | The web application |
| `scripts` | Set-up commands |
| `tests` | Unit, component, measured and system tests, with their fixtures |

## Licence

GPL-3.0. See `LICENSE`.
