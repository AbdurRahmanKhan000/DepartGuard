-- DepartGuard, Increment 2 schema: approved foreign jobs (permissions), legal fee settings,
-- verdict settings, guidance lists and Protector of Emigrants offices.
-- Added as a new file. Migrations 0001 and 0002 are never edited once applied.

-- A second kind of official page can now be imported (FR-20).
alter table import_record drop constraint if exists import_record_source_check;
alter table import_record add constraint import_record_source_check check (source in ('licence_list', 'foreign_jobs'));

-- Approved foreign jobs (FR-19, FR-75) ---------------------------------------
-- One record for each job line of a permission. The Bureau's page links every row to
-- "permission number / job number"; a permission with one job line is one record.
-- Where a row carries no job number, the job title and place of duty stand in for it.
create table foreign_job (
  id                 serial primary key,
  permission_number  text not null,          -- digits only, as the Bureau writes it
  job_key            text not null,          -- the Bureau's job number, or "title|place" when there is none
  job_title          text,
  job_title_norm     text not null default '',
  jobs_available     integer,
  jobs_total         integer,
  salary_text        text,                   -- as written on the page, for example "1200 - 1500 Rial (SAR)"
  salary_min         numeric,
  salary_max         numeric,
  salary_currency    text,                   -- for example "Rial (SAR)"
  place_of_duty      text,                   -- as written, for example "Hail, Saudi Arabia"
  country            text,
  country_norm       text not null default '',
  grant_date         date,
  oep_licence_number integer,                -- the licence that holds the permission: number ...
  oep_zone_name      text,                   -- ... and zone as the page writes it, for example "Rawalpindi"
  oep_name           text,                   -- name of the licence holder as the page writes it
  collection_date    date not null,
  first_import_id    integer references import_record (id) on delete set null,
  last_import_id     integer references import_record (id) on delete set null,
  updated_at         timestamptz not null default now(),
  unique (permission_number, job_key)
);
create index foreign_job_permission_idx on foreign_job (permission_number);
create index foreign_job_oep_idx on foreign_job (oep_licence_number);

create table foreign_job_history (
  id             serial primary key,
  foreign_job_id integer not null references foreign_job (id) on delete cascade,
  import_id      integer references import_record (id) on delete set null,
  changed_at     timestamptz not null default now(),
  previous       jsonb not null             -- the values the record held before the change
);
create index foreign_job_history_job_idx on foreign_job_history (foreign_job_id, id);

-- Legal fee settings (FR-24) ---------------------------------------------------
-- Stored data, never program code. An admin screen to change them comes in Increment 5.
create table legal_fee (
  id             serial primary key,
  offer_kind     text not null check (offer_kind in ('agent', 'agent_processing', 'direct')),
  item_code      text not null,
  item_label     text not null,
  amount         integer not null check (amount >= 0),   -- rupees
  position       integer not null,
  last_confirmed date not null,
  source_note    text not null,
  unique (offer_kind, item_code)
);

-- Verdict settings (FR-28, FR-29) ----------------------------------------------
-- One row for each flag. hard_rule = the flag alone gives "Danger"; otherwise its points are added.
create table scoring_rule (
  flag_code   text primary key,
  description text not null,
  points      integer not null check (points >= 0),
  hard_rule   boolean not null default false
);

-- Single values used by the checks (thresholds and limits).
create table check_setting (
  key         text primary key,
  value       numeric not null,
  description text not null
);

-- Guidance shown with every verdict (FR-32) ------------------------------------
create table guidance_item (
  id         serial primary key,
  kind       text not null check (kind in ('question', 'document')),
  applies_to text not null check (applies_to in ('agent', 'direct', 'all')),
  position   integer not null,
  body       text not null
);

-- Protector of Emigrants offices (FR-33) ---------------------------------------
create table protector_office (
  id        serial primary key,
  name      text not null unique,
  city      text not null,
  address   text,
  phone     text,          -- null where the Bureau's page gives none
  email     text,
  note      text
);

-- Which office serves which district. A district with no row here has no confirmed office yet.
create table district_protector_office (
  district_id integer primary key references district (id) on delete cascade,
  office_id   integer not null references protector_office (id) on delete cascade
);
