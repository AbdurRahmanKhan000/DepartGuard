-- Fix round after the live test of 6 December 2026: how much of each Bureau list is stored (problem 2),
-- and files whose kind cannot be known (problem 5c).
-- Safe on a database that already holds licences, job lines and import records: nothing stored is removed
-- or changed, except the label of rejected files whose own stored reason shows that their kind was never known.

-- 1. The total that a saved Bureau page states for its whole list
--    ("Showing 1 - 50 licences of the total 5357 licences."). Null when the page does not state one,
--    and null for every record made before this change: the total is then not known, never guessed.
alter table import_record add column if not exists stated_total integer check (stated_total is null or stated_total > 0);

-- 2. A file that is neither a licence list page nor a foreign jobs page is recorded as "not recognised".
alter table import_record drop constraint if exists import_record_source_check;
alter table import_record add constraint import_record_source_check check (source in ('licence_list', 'foreign_jobs', 'not_recognised'));

--    Records made before this change: a rejected file was recorded under the licence list when no page reader
--    knew it. Only the records whose stored reason is one that is given before any licence table was found
--    are relabelled. A rejected licence page (a column missing, no rows, a system fault) keeps its label.
update import_record
   set source = 'not_recognised'
 where source = 'licence_list' and outcome = 'rejected'
   and (reject_reason = 'The file is empty.'
     or reject_reason like 'The file is larger than 5 MB%'
     or reject_reason like 'Wrong kind of file:%'
     or reject_reason like 'No licence table found:%'
     or reject_reason = 'The file could not be read as a web page.');

-- 3. When is a stored list taken as complete? Stored value; starting value chosen by the developer.
insert into check_setting (key, value, description) values
  ('coverage.complete_percent', 100, 'A stored Bureau list is taken as complete when the number of its stored records is at least this percentage of the total that the Bureau''s own page states. While a list is not complete, or its total is not known, "not found on the list" is reported as "could not be confirmed"')
on conflict (key) do nothing;

-- 4. Weights of the findings used while a list is not complete (FR-28, FR-29). Starting values chosen by the developer.
--    None is a hard rule. The rows of the complete list (agent.no_licence, number.not_found, permission.not_found) are not changed.
insert into scoring_rule (flag_code, description, points, hard_rule) values
  ('agent.licence_not_confirmed', 'No licence was found for the agent, but the stored licence list is not complete',                        30, false),
  ('number.not_confirmed',        'The licence number entered is not among the stored licences, and the stored licence list is not complete', 10, false),
  ('permission.not_confirmed',    'The permission number is not among the stored job lines, and the stored foreign jobs list is not complete', 15, false)
on conflict (flag_code) do nothing;

-- 5. Shown in place of a complaint draft when no licence was found on a list that is not complete (FR-41).
insert into complaint_template (code, kind, title, description, body) values
('none.list_incomplete', 'explanation', 'No complaint draft: the stored licence list is not complete',
 'Shown when no licence was found for the agent while the stored copy of the Bureau''s licence list is not complete or its total is not known.',
 'No licence was found for this agent, but this system does not hold the whole of the Bureau''s list of licensed overseas employment promoters, so the agent may still be licensed. A complaint that says no licence was found would not be fair on that footing, so no complaint draft is made. Ask the agent for the licence number and check it with the Bureau or at a Protector of Emigrants office; the offices are listed with the result. If you want to report the matter as it stands, the FIA helpline is 1991.')
on conflict (code) do nothing;
