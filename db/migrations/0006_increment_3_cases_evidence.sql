-- DepartGuard, Increment 3, second part: saved cases (FR-44, FR-45, FR-46, FR-79) and the complaint
-- drafts (FR-41, FR-42, FR-43). Applies on top of 0001 to 0005. Applied with `npm run db:migrate`.

-- A saved case (FR-44): a checked offer kept by a signed-in account. It holds everything needed to show
-- the result again exactly as it was, and to work it out again later (NFR-18): the offer as entered, the
-- result, and every answer the stored official data and settings gave to that check.
-- It holds no sign-in name. It goes when its account goes (FR-79).
create table saved_case (
  id                  serial primary key,
  public_id           text not null unique,        -- random, unguessable; the only name the browser is given
  account_id          integer not null references account (id) on delete cascade,
  saved_at            timestamptz not null,
  check_date          date not null,               -- the date of the check (Pakistan time)
  verdict_level       text not null check (verdict_level in ('danger', 'caution', 'no_red_flags')),
  verdict_label       text not null,               -- "Danger", "Caution" or "No red flags found"
  offer_type          text not null check (offer_type in ('agent', 'direct')),
  agent_name          text,                        -- copied from the offer, to recognise the case in the list
  job_title           text,
  destination_country text,
  fingerprint         text not null,               -- SHA-256 of the offer details; stops the same offer being saved twice on one day
  offer               jsonb not null,              -- the offer details as entered
  result              jsonb not null,              -- verdict, reasons, findings, checks not made, records and dates, as shown
  data_used           jsonb not null,              -- every answer of the stored official data and settings to this check
  unique (account_id, fingerprint, check_date)
);
create index saved_case_account_idx on saved_case (account_id, saved_at desc, id desc);

-- Pictures of a saved case go with the case (FR-46). Migration 0005 left this link open.
-- A picture tied to a number that is not a case (none on a real installation) is untied first, so that the link can be made.
update offer_upload set case_id = null where case_id is not null and case_id not in (select id from saved_case);
alter table offer_upload add constraint offer_upload_case_fk foreign key (case_id) references saved_case (id) on delete cascade;

insert into check_setting (key, value, description) values
  ('case.max_per_account', 100, 'Most saved cases one account can hold at one time; above it, a case must be deleted before another is saved'),
  ('case.max_pictures',    3,   'Most pictures one saved case can hold');

-- Complaint drafts (FR-41, FR-42) are filled templates: the words are rows here and can be changed
-- with no change to the program. {{name}} marks a place that the program fills from the stored result.
-- kind 'draft': a draft letter. kind 'explanation': the plain words shown when no draft is offered.
-- Contact details: only what the project has on record (FIA helpline 1991 and complaint.fia.gov.pk;
-- the Protector offices of table protector_office). No postal address of the FIA, no section of a law
-- and no penalty is stated anywhere.
create table complaint_template (
  code        text primary key,
  kind        text not null check (kind in ('draft', 'explanation')),
  title       text not null,          -- shown above the draft or the explanation
  body        text not null,
  description text not null           -- for the person who edits the row: when it is used
);

insert into complaint_template (code, kind, title, description, body) values
('fia_unlicensed', 'draft', 'Complaint draft addressed to the FIA',
 'FR-41: offered when the offer was made through an agent and no licence was found for the agent, or the name is a possible copy of a licensed name.',
'COMPLAINT DRAFT. Read it, correct it and fill in every blank marked [LIKE THIS] before you send it.
DepartGuard made this draft on {{made_on}} from the check described below. DepartGuard has sent nothing to anyone. This draft is not an official document.

To: The Federal Investigation Agency (FIA)
[WRITE THE FIA OFFICE YOU SEND OR HAND THIS TO. FIA helpline: 1991. Online complaints: complaint.fia.gov.pk]

Date: [DATE]

Subject: Request to look into an offer of a job abroad made by {{agent_line}}, for whom no licence was found on the Bureau''s list

Respected Sir / Madam,

1. Who I am
I, [YOUR FULL NAME], CNIC number [YOUR CNIC NUMBER], living at [YOUR ADDRESS], phone number [YOUR PHONE NUMBER], was offered a job abroad.

2. The offer, as it was given to me
{{offer_lines}}

3. What a check of the offer found
The offer was checked on {{check_date}} with DepartGuard, which works from stored copies of the public lists of the Bureau of Emigration and Overseas Employment. The lists used and the dates on which they were collected:
{{source_lines}}
The check found:
{{finding_lines}}

4. The money
{{money_lines}}

5. Words of the offer
{{wording_lines}}

6. What I attach
{{evidence_lines}}
- [LIST ANY RECEIPT, MESSAGE, RECORDING OR OTHER PAPER YOU ATTACH]

7. What I ask
I request that this matter be looked into. [SAY IN YOUR OWN WORDS WHAT HAPPENED, WHETHER YOU PAID ANY MONEY OR GAVE YOUR PASSPORT, TO WHOM AND WHEN, AND WHAT YOU ASK FOR.]

Points 3 to 5 state only what the check found in the stored copies of the Bureau''s lists on the dates shown, and what I was told. A change the Bureau made after those dates is not in them.

Signature: ____________________
Name: [YOUR FULL NAME]
'),
('bureau_licensed', 'draft', 'Complaint draft addressed to the Bureau of Emigration and Overseas Employment, through the Protector of Emigrants',
 'FR-42: offered when the offer was made through an agent, a licence was matched, and the result is Caution or Danger.',
'COMPLAINT DRAFT. Read it, correct it and fill in every blank marked [LIKE THIS] before you send it.
DepartGuard made this draft on {{made_on}} from the check described below. DepartGuard has sent nothing to anyone. This draft is not an official document.

To: The Bureau of Emigration and Overseas Employment
{{office_lines}}

Date: [DATE]

Subject: Request to look into an offer of a job abroad made in the name of {{agent_line}}

Respected Sir / Madam,

1. Who I am
I, [YOUR FULL NAME], CNIC number [YOUR CNIC NUMBER], living at [YOUR ADDRESS], phone number [YOUR PHONE NUMBER], was offered a job abroad.

2. The offer, as it was given to me
{{offer_lines}}

3. What a check of the offer found
The offer was checked on {{check_date}} with DepartGuard, which works from stored copies of the public lists of the Bureau of Emigration and Overseas Employment. The lists used and the dates on which they were collected:
{{source_lines}}
The licence record that the offer was matched to:
{{licence_lines}}
The check found:
{{finding_lines}}

4. The money
{{money_lines}}

5. Words of the offer
{{wording_lines}}

6. What I attach
{{evidence_lines}}
- [LIST ANY RECEIPT, MESSAGE, RECORDING OR OTHER PAPER YOU ATTACH]

7. What I ask
I request that the points above be looked into and that I be told whether this offer may go ahead. [SAY IN YOUR OWN WORDS WHAT HAPPENED, WHETHER YOU PAID ANY MONEY OR GAVE YOUR PASSPORT, TO WHOM AND WHEN, AND WHAT YOU ASK FOR.]

Points 3 to 5 state only what the check found in the stored copies of the Bureau''s lists on the dates shown, and what I was told. A change the Bureau made after those dates is not in them.

Signature: ____________________
Name: [YOUR FULL NAME]
'),
('none.not_run', 'explanation', 'No complaint draft',
 'Shown when the check could not be made.',
 'The check could not be made, so there is nothing to put in a complaint draft.'),
('none.direct', 'explanation', 'No complaint draft for an offer direct from the employer',
 'Shown for every offer of the kind "direct from the employer".',
 'A complaint draft is made only for an offer through an agent, because the Bureau''s lists that this system checks against are about agents. For an offer direct from the employer, you can ask at a Protector of Emigrants office in person; the offices are listed with the result. If someone in Pakistan is arranging the job or asking you for money, check the offer again as "Through an agent". The FIA helpline is 1991.'),
('none.no_red_flags', 'explanation', 'No complaint draft: the result is "No red flags found"',
 'Shown when a licence was matched and the result is "No red flags found".',
 'The checks that could be made raised no red flag, so no complaint draft is made. This says only what the checks found in the stored records; it is not a promise about the offer.'),
('none.not_determined', 'explanation', 'No complaint draft: the check could not tell whether the agent holds a licence',
 'Shown when no licence was matched but the search was not complete: the licence number could not be read or fits more than one zone and no name was given, or a similar licensed name exists and nothing ties the offer to it.',
 'The check could not tell whether this agent holds a licence, so no complaint draft is made. Ask the agent for the licence number, written as a number and the letters of the Protector zone, and check the offer again. If you want to report the matter as it stands, the FIA helpline is 1991, and the Protector of Emigrants offices are listed with the result.'),
('note.licence_not_valid', 'explanation', 'About this draft',
 'Shown next to the Bureau draft when the matched licence is not Valid on the stored list, or is past its expiry date.',
 'The licence matched to this offer is not marked as valid on the stored copy of the Bureau''s list, or its expiry date has passed. Which office should receive a complaint in that case is not yet confirmed in this system. The draft is addressed to the Bureau, which keeps the licence record. You can also call the FIA helpline, 1991.'),
('note.copycat', 'explanation', 'About this draft',
 'Shown next to the FIA draft when the agent name is a possible copy of a licensed name.',
 'The name in this offer is close to a licensed name, but the phone number or the office city you entered does not match that licence''s official record, so the offer is not tied to any licence. The draft is therefore addressed to the FIA. It does not say who made the offer. You can also tell the licensed agency, on the phone number in its official record, that its name is being used.');
