-- DepartGuard, Increment 1 schema.
-- Plain PostgreSQL. Runs unchanged on PGlite (local, tests) and on a hosted Postgres.

create extension if not exists pg_trgm;

-- Reference data -------------------------------------------------------------

-- Protector of Emigrants zone codes used in licence numbers ("0001 / RWP").
create table zone (
  code text primary key,
  name text                      -- city name of the zone; null until confirmed
);

create table district (
  id       serial primary key,
  name     text not null,
  province text not null,
  unique (name, province)
);

-- Accounts and sessions (FR-08, FR-09, FR-10, FR-73) --------------------------

create table account (
  id            serial primary key,
  email         text unique,      -- stored in small letters
  phone         text unique,      -- stored as digits without country code or leading zero
  password_hash text not null,    -- scrypt, never the password itself (NFR-12)
  district_id   integer not null references district (id),
  role          text not null default 'worker'
                check (role in ('worker', 'returnee', 'moderator', 'analyst', 'admin')),
  status        text not null default 'active'
                check (status in ('active', 'suspended')),
  created_at    timestamptz not null default now(),
  check (email is not null or phone is not null)
);

create table session (
  token_hash text primary key,    -- SHA-256 of the cookie value
  account_id integer not null references account (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index session_account_idx on session (account_id);

-- Import records (FR-06, FR-07) ----------------------------------------------

create table import_record (
  id              serial primary key,
  upload_id       text not null,  -- one value for all files sent in one action (FR-02)
  source          text not null check (source in ('licence_list')),
  imported_at     timestamptz not null default now(),
  collection_date date not null,  -- the day the pages were saved
  file_name       text not null,
  admin_id        integer references account (id) on delete set null,
  admin_name      text not null,  -- sign-in name of the admin at the time
  outcome         text not null check (outcome in ('accepted', 'rejected')),
  reject_reason   text,
  rows_read       integer not null default 0,
  rows_added      integer not null default 0,
  rows_updated    integer not null default 0,
  rows_unchanged  integer not null default 0,
  rows_rejected   integer not null default 0
);
create index import_record_source_idx on import_record (source, outcome, collection_date);
create index import_record_upload_idx on import_record (upload_id);

create table import_rejected_row (
  id        serial primary key,
  import_id integer not null references import_record (id) on delete cascade,
  position  integer not null,     -- row position on the page, starting at 1
  reason    text not null,
  row_text  text
);

-- Licence records (FR-01, FR-04, FR-05) --------------------------------------

create table licence (
  id                  serial primary key,
  licence_number      integer not null,
  zone_code           text not null,
  title               text,
  title_norm          text not null default '',
  proprietor          text,
  proprietor_norm     text not null default '',
  status              text not null
                      check (status in ('Valid', 'Expired', 'Suspended', 'Cancelled', 'Surrendered', 'Invalid')),
  expiry_date         date,
  head_office_address text,
  head_office_city    text,
  phones              jsonb not null default '[]',
  collection_date     date not null,   -- collection date of the newest import that carried this licence
  first_import_id     integer references import_record (id) on delete set null,
  last_import_id      integer references import_record (id) on delete set null,
  updated_at          timestamptz not null default now(),
  unique (licence_number, zone_code)   -- FR-04: one record per licence number
);
create index licence_number_idx on licence (licence_number);
create index licence_title_trgm_idx on licence using gin (title_norm gin_trgm_ops);
create index licence_proprietor_trgm_idx on licence using gin (proprietor_norm gin_trgm_ops);

create table branch_office (
  id         serial primary key,
  licence_id integer not null references licence (id) on delete cascade,
  position   integer not null,
  address    text not null,
  city       text,
  phones     jsonb not null default '[]'
);
create index branch_office_licence_idx on branch_office (licence_id);

create table licence_history (
  id         serial primary key,
  licence_id integer not null references licence (id) on delete cascade,
  import_id  integer references import_record (id) on delete set null,
  changed_at timestamptz not null default now(),
  previous   jsonb not null       -- the values the record held before the change
);
create index licence_history_licence_idx on licence_history (licence_id, id);
