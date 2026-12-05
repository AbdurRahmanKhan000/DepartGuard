# Test fixtures

Every page in this folder is **synthetic**. The pages have the same layout as a saved copy
of the Bureau's licence list page, but every agency, person, address and phone number on
them is invented. No Bureau record is kept in this repository.

Run `npm run fixtures:make` to write the files again. They come from
`tests/support/syntheticPages.ts` and `tests/support/fixtureSet.ts`.

| File | What it is for |
|---|---|
| `licence-list-page-001.html` to `-005.html` | Five good pages of 50 invented licences each |
| `licence-list-page-001-one-damaged-row.html` | Page 1 with one damaged row (49 readable, 1 rejected) |
| `licence-list-page-001-status-changed.html` | Page 1 with one licence changed from Valid to Suspended |
| `licence-list-special-cases.html` | One licence of each status, one marked Valid past its expiry date, one with two branches, one with empty fields |
| `invalid/` | Files the import must reject, each with a reason (the over-5-MB file is made when the tests run) |
