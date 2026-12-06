-- DepartGuard, Increment 3, part 1: pictures of offers uploaded by workers (FR-34 to FR-38, FR-78)
-- and the stored list of warning phrases (FR-39).
-- Added as a new file. Migrations 0001 to 0004 are never edited once applied.
-- Plain PostgreSQL. Runs unchanged on PGlite (local, tests) and on a hosted Postgres.

-- Pictures of offers (FR-34) ----------------------------------------------------
-- The picture itself is kept in the database, so no other storage service and no other secret is needed.
-- A picture belongs to the browser that sent it (owner_key_hash) or, for a signed-in person, to the account.
-- Nobody else can list or fetch it (NFR-13). A picture of a check that is not saved as a case is removed
-- when its expiry time is reached (FR-78):
--     delete from offer_upload where case_id is null and expires_at <= <now>
create table offer_upload (
  id             serial primary key,
  public_id      text not null unique,       -- random, unguessable; the only name the browser is given
  owner_key_hash text not null,              -- SHA-256 of the value of the browser's http-only cookie
  account_id     integer references account (id) on delete cascade,  -- null for a visitor
  case_id        integer,                    -- null until the check is saved as a case (the saved-case table comes with a later migration)
  kind           text not null check (kind in ('advertisement', 'chat_screenshot', 'contract_photo')),
  content_type   text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),  -- found from the first bytes, not from the file name
  size_bytes     integer not null check (size_bytes > 0),
  width_px       integer not null check (width_px > 0),
  height_px      integer not null check (height_px > 0),
  content        bytea not null,
  read_outcome   text not null default 'not_read'
                 check (read_outcome in ('filled', 'not_read')),     -- 'filled': details read from it were put into the offer form (FR-35)
  confirmed_at   timestamptz,                -- when the person confirmed the details read from it (FR-36); null until then
  created_at     timestamptz not null,
  expires_at     timestamptz not null        -- created_at + the stored keeping time; has no effect once case_id is set
);
create index offer_upload_expiry_idx on offer_upload (expires_at) where case_id is null;
create index offer_upload_owner_idx on offer_upload (owner_key_hash);
create index offer_upload_account_idx on offer_upload (account_id);
create index offer_upload_case_idx on offer_upload (case_id);

-- What happened each time a picture was sent to be read (FR-35). For the admin: it says whether the reading
-- service works and, when it does not, what the service answered. It holds nothing about the person or the
-- picture, and never the key of the service.
create table reader_log (
  id          serial primary key,
  happened_at timestamptz not null,
  provider    text not null,                 -- gemini, openai, anthropic, or 'none' when no key is set
  model       text not null default '',
  outcome     text not null check (outcome in ('filled', 'nothing_read', 'not_configured', 'timeout', 'service_error', 'bad_answer')),
  message     text not null,
  took_ms     integer not null default 0
);
create index reader_log_time_idx on reader_log (happened_at desc, id desc);

-- Limits of uploading and reading. Stored values, like every other threshold.
insert into check_setting (key, value, description) values
  ('upload.max_bytes',        4194304,   'Largest picture accepted, in bytes (4 MB; the hosting service refuses a request above 4.5 MB)'),
  ('upload.max_side_px',      1600,      'Longest side of a picture, in dots. The browser makes a larger picture smaller before sending it; the server refuses a larger one'),
  ('upload.keep_hours',       24,        'Hours after which a picture of a check that was not saved as a case is removed (FR-78)'),
  ('upload.max_per_owner',    6,         'Most pictures, not yet saved in a case, that one browser or account can have stored at one time'),
  ('upload.total_max_bytes',  157286400, 'Most bytes of pictures not saved in a case that the system stores at one time (150 MB); above it, new uploads are refused'),
  ('reader.time_limit_ms',    12000,     'Longest time the reading service is waited for, in milliseconds, before the person is told to fill in the form by hand');

-- Warning phrases (FR-39) ---------------------------------------------------------
-- Stored data: a row can be added, changed, switched off or removed with no change to the program (NFR-16).
-- The phrase is compared with the words of the offer after both are put in one plain form
-- (small letters, punctuation dropped, "100%" = "100 percent" = "سو فیصد", Urdu letter variants made the same).
create table warning_phrase (
  id          serial primary key,
  phrase      text not null,
  language    text not null check (language in ('english', 'roman_urdu', 'urdu')),
  category    text not null check (category in ('promise', 'no_process', 'pressure', 'money_first')),
  explanation text not null,                 -- shown to the worker: why such wording is a warning sign
  active      boolean not null default true,
  unique (phrase, language)
);

-- Starting list. The phrases and the Urdu and Roman Urdu wordings are the developer's starting values,
-- still to be read and corrected by the project owner. The first three English rows are the examples of FR-39.
insert into warning_phrase (phrase, language, category, explanation) values
  ('100% visa guarantee',       'english', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('no interview',              'english', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('pay today, limited seats',  'english', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('visa guarantee',            'english', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('guaranteed visa',           'english', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('visa guaranteed',           'english', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('100% guarantee',            'english', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('guaranteed job',            'english', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('job guarantee',             'english', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('without interview',         'english', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('no medical',                'english', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('without medical',           'english', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('no documents required',     'english', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('pay today',                 'english', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('limited seats',             'english', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('last chance',               'english', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('today only',                'english', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('offer ends today',          'english', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('advance payment',           'english', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('pay in advance',            'english', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('token money',               'english', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('send money first',          'english', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),

  ('visa pakka',                'roman_urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('pakka visa',                'roman_urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('visa ki guarantee',         'roman_urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('visa ki garanti',           'roman_urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('sau fisad guarantee',       'roman_urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('sau fisad garanti',         'roman_urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('interview nahi',            'roman_urdu', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('bagair interview',          'roman_urdu', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('medical nahi',              'roman_urdu', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('bagair medical',            'roman_urdu', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('seats kam hain',            'roman_urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('mehdood seats',             'roman_urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('jaldi karein',              'roman_urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('sirf aaj',                  'roman_urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('akhri mauqa',               'roman_urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('aaj hi paise jama karwain', 'roman_urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('pehle paise',               'roman_urdu', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('paise pehle',               'roman_urdu', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('advance jama karwain',      'roman_urdu', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),

  ('100% ویزا گارنٹی',          'urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('ویزا کی گارنٹی',            'urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('سو فیصد گارنٹی',            'urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('پکا ویزا',                  'urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('ویزا پکا',                  'urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('گارنٹی کے ساتھ',            'urdu', 'promise',    'No agent can promise a visa or a job. The embassy and the employer decide, and the Bureau must approve the job first.'),
  ('انٹرویو نہیں',              'urdu', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('بغیر انٹرویو',              'urdu', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('بغیر میڈیکل',               'urdu', 'no_process', 'A job abroad has steps: the employer chooses the worker, and a medical test and papers are needed. An offer that says a step is not needed leaves out something that protects you.'),
  ('محدود سیٹیں',               'urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('سیٹیں محدود ہیں',           'urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('جلدی کریں',                 'urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('آخری موقع',                 'urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('صرف آج',                    'urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('آج ہی رقم جمع کروائیں',     'urdu', 'pressure',   'Hurrying you to pay leaves you no time to check the licence and the permission number. A lawful offer can wait for a check.'),
  ('پہلے رقم',                  'urdu', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('رقم پہلے',                  'urdu', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('ایڈوانس رقم',               'urdu', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.'),
  ('ایڈوانس جمع کروائیں',       'urdu', 'money_first', 'Money paid before the papers are ready is hard to get back. Pay only into a bank account in the name of the licensed company, after you have checked the permission number, and keep the receipt.');

-- Weights of the wording flags (FR-39 with FR-28, FR-29). One row for each kind of warning phrase.
-- None is a hard rule: wording alone gives "Caution", and "Danger" only when the points reach the stored total.
-- Starting values chosen by the developer, still to be decided by the project owner.
insert into scoring_rule (flag_code, description, points, hard_rule) values
  ('wording.promise',     'The words of the offer promise a visa or a job',                 15, false),
  ('wording.money_first', 'The words of the offer ask for money first',                     15, false),
  ('wording.pressure',    'The words of the offer hurry the person to pay or decide',       10, false),
  ('wording.no_process',  'The words of the offer say that a normal step is not needed',    10, false);
