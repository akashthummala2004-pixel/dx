-- Mind Masters EdTech platform schema
-- Works on Supabase Postgres (via DATABASE_URL) and on the embedded PGlite dev database.
-- Every tenant-owned table carries institution_id and is protected by row-level security.
-- The app switches to the restricted role `app_user` inside each request transaction and sets
-- app.institution_id / app.user_id / app.role, so the database itself enforces isolation.


do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'app_user') then
    create role app_user nologin;
  end if;
end $$;
-- the connecting role must be allowed to SET ROLE app_user (no-op for superusers)
do $$ begin
  execute format('grant app_user to %I', current_user);
exception when others then null;
end $$;

create schema if not exists app;
grant usage on schema app to app_user;

create or replace function app.iid() returns uuid language sql stable as
$$ select nullif(current_setting('app.institution_id', true), '')::uuid $$;
create or replace function app.uid() returns uuid language sql stable as
$$ select nullif(current_setting('app.user_id', true), '')::uuid $$;
create or replace function app.role() returns text language sql stable as
$$ select coalesce(nullif(current_setting('app.role', true), ''), 'none') $$;

-- ───────────────────────── Organisation ─────────────────────────
create table institutions (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  kind text not null check (kind in ('school', 'college')),
  board text,                         -- CBSE / ICSE / State / University
  default_language text not null default 'en',
  tutor_enabled boolean not null default true,
  created_at timestamptz not null default now()
);

-- A branch is a campus for school groups, or a department for colleges
create table branches (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  name text not null,
  city text,
  kind text not null default 'campus' check (kind in ('campus', 'department'))
);

create table users (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  branch_id uuid references branches(id) on delete set null,
  role text not null check (role in ('management', 'principal', 'hod', 'teacher', 'student', 'parent')),
  name text not null,
  email text not null unique,
  phone text,
  password_hash text not null,
  preferred_language text not null default 'en',
  created_at timestamptz not null default now()
);

create table sections (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  branch_id uuid not null references branches(id) on delete cascade,
  grade text not null,                -- "Class 8" or "B.Tech CSE · Sem 3"
  name text not null,                 -- "A"
  academic_year text not null default '2026-27'
);

create table student_profiles (
  user_id uuid primary key references users(id) on delete cascade,
  institution_id uuid not null references institutions(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  roll_no text not null,
  gender text check (gender in ('M', 'F', 'O')),
  guardian_id uuid references users(id) on delete set null
);

create table subjects (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  name text not null,
  code text,
  grade text not null
);

-- Chapters (parent_id null) and sub-topics (parent_id = chapter): the unit of the gap heatmap
create table topics (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  parent_id uuid references topics(id) on delete cascade,
  name text not null,
  position int not null default 0
);

create table teacher_assignments (
  institution_id uuid not null references institutions(id) on delete cascade,
  teacher_id uuid not null references users(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  primary key (teacher_id, section_id, subject_id)
);

-- ───────────────────────── Outcomes (OBE / NAAC / NBA) ─────────────────────────
create table course_outcomes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  code text not null,
  description text not null
);

create table program_outcomes (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  code text not null,
  description text not null
);

create table co_po_map (
  institution_id uuid not null references institutions(id) on delete cascade,
  co_id uuid not null references course_outcomes(id) on delete cascade,
  po_id uuid not null references program_outcomes(id) on delete cascade,
  level int not null check (level between 1 and 3),
  primary key (co_id, po_id)
);

-- ───────────────────────── Content & assessment ─────────────────────────
create table materials (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  uploaded_by uuid not null references users(id),
  title text not null,
  filename text,
  page_count int,
  content text not null,
  created_at timestamptz not null default now()
);

create table questions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  topic_id uuid references topics(id) on delete set null,
  material_id uuid references materials(id) on delete set null,
  co_id uuid references course_outcomes(id) on delete set null,
  type text not null check (type in ('mcq', 'true_false', 'short')),
  stem text not null,
  options jsonb,                      -- ["…","…"] for mcq / true_false
  answer text not null,               -- correct option text, or model answer for short
  explanation text,
  bloom text not null default 'understand'
    check (bloom in ('remember', 'understand', 'apply', 'analyze', 'evaluate', 'create')),
  difficulty int not null default 2 check (difficulty between 1 and 3),
  language text not null default 'en',
  status text not null default 'draft' check (status in ('draft', 'approved')),
  source text not null default 'manual' check (source in ('manual', 'ai', 'seed')),
  created_by uuid references users(id),
  created_at timestamptz not null default now()
);

create table assessments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  title text not null,
  created_by uuid not null references users(id),
  duration_min int not null default 30,
  status text not null default 'draft' check (status in ('draft', 'published', 'closed')),
  due_at timestamptz,
  created_at timestamptz not null default now()
);

create table assessment_questions (
  institution_id uuid not null references institutions(id) on delete cascade,
  assessment_id uuid not null references assessments(id) on delete cascade,
  question_id uuid not null references questions(id) on delete cascade,
  position int not null,
  marks numeric not null default 1,
  primary key (assessment_id, question_id)
);

create table attempts (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  assessment_id uuid references assessments(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  mode text not null default 'assessment' check (mode in ('assessment', 'practice')),
  started_at timestamptz not null default now(),
  submitted_at timestamptz,
  score numeric,
  max_score numeric
);

create table responses (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  attempt_id uuid not null references attempts(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  question_id uuid not null references questions(id) on delete cascade,
  topic_id uuid references topics(id) on delete set null,
  response text,
  is_correct boolean not null default false,
  score numeric not null default 0,
  max_score numeric not null default 1,
  feedback text,
  answered_at timestamptz not null default now()
);
create index responses_student_topic on responses (student_id, topic_id);

create table syllabus_progress (
  institution_id uuid not null references institutions(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  topic_id uuid not null references topics(id) on delete cascade,
  covered_on date not null default current_date,
  primary key (section_id, topic_id)
);

-- ───────────────────────── AI tutor (logged, teacher-visible) ─────────────────────────
create table tutor_sessions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  subject_id uuid references subjects(id) on delete set null,
  title text not null,
  flagged boolean not null default false,
  created_at timestamptz not null default now()
);

create table tutor_messages (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  session_id uuid not null references tutor_sessions(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  role text not null check (role in ('student', 'tutor')),
  content text not null,
  flag_reason text,
  created_at timestamptz not null default now()
);

create table copilot_docs (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  author_id uuid not null references users(id) on delete cascade,
  kind text not null,
  title text not null,
  input jsonb not null default '{}',
  content text not null,
  language text not null default 'en',
  created_at timestamptz not null default now()
);

-- ───────────────────────── ERP core ─────────────────────────
create table attendance (
  institution_id uuid not null references institutions(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  date date not null,
  status text not null check (status in ('present', 'absent', 'late')),
  marked_by uuid references users(id),
  primary key (student_id, date)
);

create table fee_invoices (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  title text not null,
  amount numeric not null,
  due_date date not null,
  status text not null default 'due' check (status in ('due', 'paid')),
  paid_at timestamptz
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  recipient_id uuid references users(id) on delete cascade,
  channel text not null check (channel in ('whatsapp', 'email', 'app')),
  language text not null default 'en',
  subject text,
  body text not null,
  status text not null default 'queued' check (status in ('queued', 'sent', 'simulated', 'failed')),
  error text,
  created_at timestamptz not null default now()
);

create table audit_log (
  id bigint generated always as identity primary key,
  institution_id uuid not null references institutions(id) on delete cascade,
  user_id uuid references users(id) on delete set null,
  action text not null,
  detail jsonb,
  at timestamptz not null default now()
);

-- ───────────────────────── Row-level security ─────────────────────────
-- Students may only see their own learning records; parents only their children's.
create or replace function app.can_see_student(sid uuid) returns boolean
language sql stable as $$
  select case app.role()
    when 'student' then sid = app.uid()
    when 'parent' then exists (
      select 1 from student_profiles sp where sp.user_id = sid and sp.guardian_id = app.uid())
    else true
  end
$$;

do $$
declare t text;
begin
  foreach t in array array[
    'branches', 'users', 'sections', 'student_profiles', 'subjects', 'topics',
    'teacher_assignments', 'course_outcomes', 'program_outcomes', 'co_po_map', 'materials',
    'questions', 'assessments', 'assessment_questions', 'syllabus_progress', 'copilot_docs',
    'notifications', 'audit_log', 'fee_invoices', 'attendance',
    'attempts', 'responses', 'tutor_sessions', 'tutor_messages'
  ] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (institution_id = app.iid()) with check (institution_id = app.iid())', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;

  -- learner-level restriction, layered on top of tenant isolation (policies are AND-ed when restrictive)
  foreach t in array array['attempts', 'responses', 'tutor_sessions', 'tutor_messages', 'attendance', 'fee_invoices'] loop
    execute format('create policy learner_privacy on %I as restrictive using (app.can_see_student(student_id))', t);
  end loop;
end $$;

alter table institutions enable row level security;
create policy own_institution on institutions using (id = app.iid());
grant select, update on institutions to app_user;
grant usage on all sequences in schema public to app_user;
grant execute on all functions in schema app to app_user;

-- ───────────────────────── Analytics views ─────────────────────────
-- security_invoker makes views respect the caller's RLS (PG15+)
create view topic_mastery with (security_invoker = true) as
  select r.institution_id, r.student_id, r.topic_id,
         count(*)::int as attempts,
         sum(case when r.is_correct then 1 else 0 end)::int as correct,
         round(100.0 * sum(r.score) / nullif(sum(r.max_score), 0))::int as mastery
  from responses r
  where r.topic_id is not null
  group by r.institution_id, r.student_id, r.topic_id;
grant select on topic_mastery to app_user;
