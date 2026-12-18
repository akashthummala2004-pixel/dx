-- 002: self-service onboarding, account lifecycle, notices, fee collection, payments

-- ── institutions: profile + payment gateway ──
alter table institutions add column code text;
update institutions set code = lower(regexp_replace(left(name, 12), '[^a-zA-Z0-9]+', '', 'g')) || substr(id::text, 1, 4) where code is null;
alter table institutions alter column code set not null;
create unique index institutions_code on institutions (code);
alter table institutions add column address text;
alter table institutions add column contact_phone text;
alter table institutions add column contact_email text;
alter table institutions add column razorpay_key_id text;
alter table institutions add column razorpay_key_secret_enc text;
alter table institutions add column razorpay_webhook_secret_enc text;
alter table institutions add column late_fee_note text;

-- ── users: phone/username login, lifecycle ──
alter table users alter column email drop not null;
alter table users add column username text;
create unique index users_username on users (lower(username)) where username is not null;
create unique index users_email_ci on users (lower(email)) where email is not null;
create index users_phone on users (phone);
alter table users add column active boolean not null default true;
alter table users add column must_change_password boolean not null default false;
alter table users add column last_login_at timestamptz;

alter table student_profiles add column admission_no text;
alter table student_profiles add column date_of_birth date;
create unique index student_admission on student_profiles (institution_id, admission_no) where admission_no is not null;

-- ── auth tokens & login throttling: system-only (no app_user grants) ──
create table auth_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references users(id) on delete cascade,
  purpose text not null check (purpose in ('invite', 'reset')),
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
alter table auth_tokens enable row level security;

create table login_attempts (
  id bigint generated always as identity primary key,
  identifier text not null,
  ip text,
  success boolean not null,
  at timestamptz not null default now()
);
create index login_attempts_lookup on login_attempts (identifier, at);
alter table login_attempts enable row level security;

-- ── notices / circulars ──
create table notices (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  branch_id uuid references branches(id) on delete cascade,
  section_id uuid references sections(id) on delete cascade,
  audience text not null check (audience in ('all', 'staff', 'students', 'parents')),
  title text not null,
  body text not null,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- ── fees & payments ──
alter table fee_invoices add column discount numeric not null default 0;
alter table fee_invoices add column payment_method text;
alter table fee_invoices add column payment_ref text;
alter table fee_invoices add column notes text;
alter table fee_invoices add column created_at timestamptz not null default now();

create table payments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  invoice_id uuid not null references fee_invoices(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  gateway text not null default 'razorpay',
  order_id text not null unique,
  payment_id text,
  amount numeric not null,
  status text not null default 'created' check (status in ('created', 'paid', 'failed')),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);

do $$
declare t text;
begin
  foreach t in array array['notices', 'payments'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (institution_id = app.iid()) with check (institution_id = app.iid())', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;
end $$;
create policy learner_privacy on payments as restrictive using (app.can_see_student(student_id));
grant usage on all sequences in schema public to app_user;
