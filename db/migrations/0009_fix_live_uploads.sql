-- DepartGuard, fix round after the live test of 6 December 2026: pictures of offers.
-- Added as a new file. Migrations 0001 to 0006 are never edited once applied. It does not depend on 0007 or 0008.
-- Plain PostgreSQL. Runs unchanged on PGlite (local, tests) and on a hosted Postgres. Safe on a database that holds data:
-- it changes no row of any table and may be run on a database where its settings exist already.

-- The record of picture reading (FR-35) now also holds the uploads that were refused before any reading:
--   refused_limit  the person had the stored number of unsaved pictures already (upload.max_per_owner)
--   refused_full   the space for unsaved pictures was full (upload.total_max_bytes)
-- Such a row holds no picture and nothing about the person. Every row already stored keeps a value that is still allowed.
alter table reader_log drop constraint if exists reader_log_outcome_check;
alter table reader_log add constraint reader_log_outcome_check
  check (outcome in ('filled', 'nothing_read', 'not_configured', 'timeout', 'service_error', 'bad_answer', 'refused_limit', 'refused_full'));

-- The evidence pack (FR-40) and the size of a stored picture. Stored values, like every other threshold.
insert into check_setting (key, value, description) values
  ('pack.max_bytes',            4000000, 'Largest evidence pack (PDF), in bytes. The hosting service refuses an answer above 4.5 MB. A picture that would take the pack over this is listed in the pack, not placed in it'),
  ('pack.picture_target_bytes', 1000000, 'Size, in bytes, above which the browser saves a picture again as a JPEG of lower quality (and, if needed, fewer dots) before sending it, so that three pictures fit in one evidence pack')
on conflict (key) do nothing;
