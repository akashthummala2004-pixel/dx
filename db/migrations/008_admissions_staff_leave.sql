-- Admissions enquiry CRM, staff leave and substitution (cover) management. Additive only.

-- ── admissions / enquiries ──
create table enquiries (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  student_name text not null,
  grade text,                                           -- class / programme applied for
  parent_name text,
  phone text,
  email text,
  source text not null default 'walk_in' check (source in ('walk_in', 'phone', 'website', 'referral', 'social', 'newspaper', 'other')),
  status text not null default 'new' check (status in ('new', 'contacted', 'visit', 'applied', 'admitted', 'lost')),
  next_follow_up date,
  notes text,
  lost_reason text,
  assigned_to uuid references users(id) on delete set null,
  student_id uuid references users(id) on delete set null,    -- set once admitted
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (phone is not null or email is not null)
);
create index enquiries_status on enquiries (institution_id, status, next_follow_up);
create index enquiries_created on enquiries (institution_id, created_at);

create table enquiry_activity (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  enquiry_id uuid not null references enquiries(id) on delete cascade,
  author_id uuid references users(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index enquiry_activity_enquiry on enquiry_activity (enquiry_id, created_at);

-- ── staff leave ──
-- yearly allowance per leave type, e.g. {"casual":12,"sick":10,"earned":15}; null = these defaults
alter table institutions add column if not exists staff_leave_quota jsonb;

create table staff_leave (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  staff_id uuid not null references users(id) on delete cascade,
  kind text not null default 'casual' check (kind in ('casual', 'sick', 'earned', 'duty', 'unpaid')),
  from_date date not null,
  to_date date not null,
  reason text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled')),
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index staff_leave_staff on staff_leave (staff_id, from_date);
create index staff_leave_dates on staff_leave (institution_id, status, from_date, to_date);

-- one cover teacher per class period on a given day
create table substitutions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  date date not null,
  section_id uuid not null references sections(id) on delete cascade,
  period int not null check (period between 1 and 12),
  subject_id uuid references subjects(id) on delete set null,
  absent_teacher_id uuid references users(id) on delete set null,
  substitute_id uuid not null references users(id) on delete cascade,
  leave_id uuid references staff_leave(id) on delete set null,
  note text,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (date, section_id, period)
);
create index substitutions_sub on substitutions (substitute_id, date);
create index substitutions_date on substitutions (institution_id, date);

do $$
declare t text;
begin
  foreach t in array array['enquiries', 'enquiry_activity', 'staff_leave', 'substitutions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (institution_id = (select app.iid())) with check (institution_id = (select app.iid()))', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;
  -- admissions data is for the office and leadership only
  foreach t in array array['enquiries', 'enquiry_activity'] loop
    execute format($p$create policy office_only on %I as restrictive
      using ((select app.role()) in ('management', 'principal'))$p$, t);
  end loop;
  -- staff records are never visible to students or parents
  foreach t in array array['staff_leave', 'substitutions'] loop
    execute format($p$create policy staff_only on %I as restrictive
      using ((select app.role()) in ('management', 'principal', 'hod', 'teacher'))$p$, t);
  end loop;
end $$;
grant usage on all sequences in schema public to app_user;
