# DepartGuard

**Overseas Job Fraud Guard.** A person who has been offered a job abroad enters what the agent told them, and DepartGuard checks it against the public lists of Pakistan's Bureau of Emigration and Overseas Employment and says what it found.

Semester project for Software Engineering. Author: Abdur Rahman Khan.

## What this version does (Increments 1, 2 and 3)

- **Official data.** An admin saves the pages of the Bureau's list of licensed overseas employment promoters in a browser (Ctrl+S, "Webpage, HTML only") and uploads them, many files at once. DepartGuard reads each row, stores it, updates records that changed, keeps the old values in a history, rejects files and rows it cannot read with the reason, and keeps a record of every import.
- **Accounts and roles.** Create an account with a phone number or an email address, a password and a home district. Sign in and out. Roles: worker / family, returnee / mentor, moderator, analyst, admin. Every function is checked against the role on the server.
- **Check an offer.** Anyone, with or without an account, enters the offer. DepartGuard finds the licence by its number, lists the closest licensed names, flags a name that copies a licensed one, shows the licence's status and expiry date, compares the name, phone and city with the official record, and shows the date of the data it used.

- **Permission check.** The admin uploads saved pages of the Bureau's list of approved foreign jobs in the same way (pages of both lists can go in one upload; each file is recognised by its table). DepartGuard looks the permission number up, checks that the permission belongs to the same licence as the agent, and compares the promised country, job and salary with it.
- **Money check.** The legal fees are stored settings with the date they were last confirmed. DepartGuard works out how much more than the legal fees is being asked, flags payment to a personal account, to a mobile wallet or in cash without a receipt, and flags money asked for before a permission number is given.
- **Result with reasons.** One result: **Danger**, **Caution** or **No red flags found**. Some findings alone give Danger (no licence found, a licence that is not valid, a likely copy of a licensed name); the others carry points that are added up. The weights and the Danger total are stored settings. Every reason names the official record or the setting it rests on, with its date. Checks that could not be made because a detail was missing are listed. Questions to ask, documents to demand and the Protector of Emigrants office for the district come with every result. An offer direct from an employer skips the agent and permission checks, and the result says so. If an agent name, a licence number or a permission number was typed on a direct offer, the result says at the top, next to the verdict, that those details were not checked, and to check again as "Through an agent" if any person or office in Pakistan is arranging the job or asking for money.

- **Pictures of an offer (Increment 3).** A worker can upload a picture of an advertisement, a chat or a contract. An outside AI service copies what is written in it into the form; the worker checks every box and confirms before the check is made. See "Reading uploaded pictures" below.
- **Wording check (Increment 3).** The words of the offer are compared with a stored list of warning phrases in English, Roman Urdu and Urdu. Each phrase found is a reason in the result, quoted as it stands in the offer.
- **Saved cases (Increment 3).** A signed-in person can save a checked offer as a case: the offer as entered, the result, the records, settings and dates it rests on, and its pictures. **My cases** lists them, newest first. An opened case shows the stored result as it was on the day of its check, with a note that the lists may have changed since. A case can be deleted with its pictures, after a confirm step. Only the owner can see a case; no admin screen shows cases or pictures. A visitor is asked to sign in to save; the details stay in the browser meanwhile.
- **Evidence pack (Increment 3).** One PDF made from a result just shown or from a saved case: the offer, the pictures (JPEG and PNG), the official records used, the result with its reasons, and the dates. Its first page says it is a record of a check on stored copies of the Bureau's public lists, not an official document.
- **Complaint draft (Increment 3).** A draft letter filled in from the result: to the FIA when no licence was found for the agent, or to the Bureau of Emigration and Overseas Employment through the Protector of Emigrants office of the worker's district when the agent is licensed and the result is Caution or Danger. When no draft applies, the page says why. The worker corrects the draft, then copies it or downloads it as a text file. DepartGuard sends nothing to anyone and does not ask for a CNIC number.
- **Delete my account (Increment 3).** On the page **Account**, after typing the password again. The account, its saved cases, its pictures and its sessions are removed at once. The last admin account cannot be deleted. Import records of a deleted admin stay, with "a deleted admin account" in place of the name.

The result is worked out by fixed rules from stored data only. No AI takes part in it, in the evidence pack or in the drafts. It says what the checks found in the stored records; it is not a promise about an offer. Re-checking saved cases, reports and alerts come in later increments.

### Limits to know about (Increment 3)

- **Urdu in the PDF.** The evidence pack uses the standard PDF letters, which cannot draw Urdu script. Where the offer has words in Urdu script, the pack prints `[words in Urdu script]` and says how many letters were left out; the words are on the case page and in the uploaded picture. Nothing is dropped without a mark.
- **WebP pictures** are kept with the case and shown on its page but are not placed in the PDF; the pack says so for each one.
- **Size of the pack.** Pictures go into the PDF as they were uploaded. Three pictures of the largest size (4 MB each) give a PDF of about 12.5 MB, which has not been tried on a hosting service that limits the size of an answer.
- **Drafts are in English only**, carry no citation of any law, and were not read by a lawyer, by the FIA or by the Bureau.
- The complaint templates are rows of the table `complaint_template`; the limits (100 cases for one account, 3 pictures for one case) are rows of `check_setting`. There is no screen for them yet.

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
| `AI_PROVIDER` | no | Which outside AI service reads uploaded pictures: `gemini`, `openai` or `anthropic`. Empty means `gemini`. |
| `AI_API_KEY` | for reading pictures | The key of that service. Empty means pictures are not read; workers fill in the form themselves. |
| `AI_MODEL` | no | The model to use in place of the built-in choice for the service. |

Put them in `.env.local` (copied from `.env.example`). The web application and the set-up commands both read that file.

Never commit real values. `.env.example` lists the names only.

## Reading uploaded pictures

A worker can upload a picture of an offer (an advertisement, a screenshot of a chat, or a photo of a contract; JPEG, PNG or WebP, up to 4 MB). The picture is sent to an outside AI service, which copies what is written in it into the offer form. The worker must then check every box and tick a box to confirm before the check can be made. The service only fills the form. It never decides the result: the check is made by the rules of the system from what the worker confirmed.

What to set, in the settings of the hosting service (on Vercel: Project Settings, Environment Variables), then deploy again:

- `AI_API_KEY`: the key of the service. With no key, the worker is told that reading is not available, and the form is filled in by hand as before.
- `AI_PROVIDER`: `gemini` (used when empty), `openai` or `anthropic`.
- `AI_MODEL`: only if you want another model. The built-in choices are `gemini-3.5-flash-lite`, `gpt-4o-mini` and `claude-haiku-4-5`. If the service says the model is not available for the key, set this to a model that the key can use.

There is no screen for the key. An admin can see whether reading works, and what the service answered at the latest reads, on the page **Picture reading**. The key is never shown or written to a log. When the service fails or takes longer than the time limit (12 seconds to start with), no other model or service is tried: the worker is told, and fills in the form by hand.

**Not tried against a real service.** The three adapters were written from the public descriptions of the services and tested only with a stand-in for the network. No real key was used, so the model names above, the exact form of the requests and the real reading time are not confirmed. Try one picture after setting the key, and look at the page Picture reading.

**Privacy.** Before uploading, the worker is told that the picture is sent to an outside AI service and is asked to hide CNIC and passport numbers. With a free key, the service may use or review what is sent to it; read the terms of the service you choose. The picture is kept in the database, only the browser (or account) that uploaded it can open it, and no admin screen shows it. A picture of a check that is not saved as a case is removed after 24 hours: the site removes old pictures whenever a picture is uploaded or an offer is checked, and `npm run uploads:clean` does the same from the command line (useful as a daily scheduled run on a quiet site).

The limits (size of a picture, longest side, hours kept, time limit of a read) are rows of the table `check_setting`. The warning phrases that the words of an offer are compared with are rows of the table `warning_phrase`, and their weights are rows of `scoring_rule`; a change to a row changes the next check, with no change to the program.

## Putting it on a hosted Postgres (for example Supabase) and Vercel

1. Copy `.env.example` to `.env.local` and set `DATABASE_URL` to the database's connection string. On Supabase use the **Session pooler** string from the Connect button (the user in it looks like `postgres.abcdefgh`, not plain `postgres`). Replace `[YOUR-PASSWORD]` with the database password, without the square brackets. A password of letters and numbers only avoids trouble with signs such as `@`, `#`, `/`, `:` and `?`.
2. Run `npm run db:migrate` once, and again after every update that adds a file to `db/migrations`. Increment 3 adds `0005_increment_3_uploads_wording.sql` and `0006_increment_3_cases_evidence.sql`; the one command applies both.
3. Fill in `ADMIN_SIGN_IN_NAME`, `ADMIN_PASSWORD` and `ADMIN_DISTRICT` in `.env.local` and run `npm run admin:create` once.
4. Vercel: framework Next.js, build command `npm run build`, install command `npm install`, Node.js 24, and the environment variable `DATABASE_URL` (the same Session pooler string); for reading pictures also `AI_API_KEY`, and `AI_PROVIDER` and `AI_MODEL` if wanted (see above). The built-in local database is for a computer and for tests only; a hosted site must have `DATABASE_URL`.
5. For speed, keep the Vercel function region (Project Settings, Functions) close to the region of the database.

## Tests

```
npm test               # unit and component tests
npm run test:nfr       # measured checks at service level
npm run build && npx playwright install chromium && npm run test:system   # the running system in a browser
```

The cases that read the evidence pack back call the poppler tools (`pdftotext`, `pdfinfo`, `pdfimages`, `pdftoppm`). They must be installed where the tests run (Ubuntu: `sudo apt-get install poppler-utils`; on Windows, install poppler and put its `bin` folder on the PATH). The web application itself does not need them.

Every test case writes its input, expected result, actual result and pass/fail to `reports/cases/`. The same tests run on GitHub on every push (`.github/workflows/ci.yml`).

All agents in `tests/fixtures` are invented. No real Bureau data is kept in this repository.

## Fix round of 6 December 2026 (after the live test)

Run `npm run db:migrate` once after updating. It applies `0007_fix_live_coverage.sql`, `0008_fix_live_wording_matching.sql` and `0009_fix_live_uploads.sql`. They change no stored offer, case or account and may be run on a database that holds data. Then upload one page of each Bureau list again, so that the totals of the lists become known.

- **How much of a list is stored.** Each saved Bureau page states the size of its whole list ("Showing 1 - 50 licences of the total 5357 licences"). The import stores that total, and the page **Import records** shows how much of each list is stored. While a list is not complete, or its total is not known, something that is not found on it is reported as "could not be confirmed" (a Caution weight) with a notice at the top of the result, and no complaint draft is made for "no licence found". When the whole list is stored, "No licence was found for this agent" is the Danger rule as before. The share that counts as complete is the stored setting `coverage.complete_percent` (100).
- **Files.** A file that is neither list is recorded as "Not recognised".
- **Warning phrases.** Phrases are rows of `warning_phrase`; a phrase may hold the mark `{n}` for a number. Other spellings, number words, the words that deny a phrase ("no", "nahi") and the word forms of agency names ("Agency" / "Agencies") are rows of `word_rule`. The reach of a denial word is `wording.negation_words_before` (4) and `wording.negation_words_after` (2) in `check_setting`. A phrase that the offer denies ("there is no visa guarantee") is not counted; the result names it as information. No native reader has checked the Urdu and Roman Urdu rows yet.
- **Licence numbers** may be typed number first (0008 / RWP) or zone first (RWP 0008, GRT 5).
- **Stored pictures.** The offer form lists your own pictures that are not saved in a case (at most 6, each removed after 24 hours). You can use one with a check or remove it.
- **Evidence pack size.** `pack.max_bytes` (4,000,000) and `pack.picture_target_bytes` (1,000,000) are stored settings. A picture that does not fit is listed in the pack, not placed.
- **Sign out** is a plain form (POST `/api/sign-out`); it works without scripts.
- **Picture reading record.** It also lists uploads refused at the picture limit. "The service returned N of 12 values" counts what the service read, not the boxes filled in the form.

## Folders

| Folder | What is in it |
|---|---|
| `db/migrations` | The database schema and reference lists, as plain SQL |
| `src/domain` | Small pure rules: licence numbers, phone numbers, dates, name closeness |
| `src/importer` | Reads a saved Bureau page (licence list or foreign jobs) into rows |
| `src/engine` | The checking engine: one small module per check, run one after another. No database, no web code, no AI |
| `src/data` | Database access |
| `src/services` | Import, accounts and roles, the offer check, uploads, saved cases |
| `src/reader` | The adapters of the outside services that read a picture into the form |
| `src/evidence` | Builds the evidence pack (PDF) |
| `src/web`, `src/app`, `src/components` | The web application |
| `public` | The DepartGuard logo as vector text: `logo-full.svg` (mark, name and tagline) and `logo-mark.svg` (the mark alone, also the site icon `src/app/icon.svg`) |
| `scripts` | Set-up commands |
| `tests` | Unit, component, measured and system tests, with their fixtures |

## Licence

GPL-3.0. See `LICENSE`.
