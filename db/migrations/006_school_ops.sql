-- School operations: term examinations & report cards, timetable, school calendar,
-- leave requests and parent–teacher messages. Additive only.

alter table institutions add column if not exists grading jsonb;   -- [{"grade":"A1","min":91,"point":10},…]; null = CBSE 8-point
alter table institutions add column if not exists periods jsonb;   -- [{"label":"1","start":"09:00","end":"09:45"},…]

-- ── examinations ──
create table exams (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  branch_id uuid references branches(id) on delete cascade,
  name text not null,                                  -- "Term 1 examination"
  academic_year text not null default '2026-27',
  start_date date,
  end_date date,
  status text not null default 'draft' check (status in ('draft', 'published')),
  published_at timestamptz,
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

-- one paper per section × subject, with its date and maximum marks (the exam schedule)
create table exam_papers (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  exam_id uuid not null references exams(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  exam_date date,
  start_time time,
  max_marks numeric not null default 100 check (max_marks > 0),
  pass_marks numeric not null default 33,
  submitted_at timestamptz,                            -- teacher locked the marks sheet
  submitted_by uuid references users(id) on delete set null,
  unique (exam_id, section_id, subject_id)
);

create table exam_marks (
  institution_id uuid not null references institutions(id) on delete cascade,
  paper_id uuid not null references exam_papers(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  marks numeric,
  absent boolean not null default false,
  remarks text,
  entered_by uuid references users(id) on delete set null,
  entered_at timestamptz not null default now(),
  primary key (paper_id, student_id)
);
create index exam_marks_student on exam_marks (student_id);

-- ── timetable ──
create table timetable_slots (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  day int not null check (day between 1 and 6),        -- 1 = Monday
  period int not null check (period between 1 and 12),
  subject_id uuid references subjects(id) on delete cascade,
  teacher_id uuid references users(id) on delete set null,
  room text,
  unique (section_id, day, period)
);
create index timetable_teacher on timetable_slots (teacher_id, day, period);

-- ── calendar ──
create table school_events (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  branch_id uuid references branches(id) on delete cascade,
  kind text not null check (kind in ('holiday', 'exam', 'event', 'ptm', 'sports', 'other')),
  title text not null,
  description text,
  start_date date not null,
  end_date date not null,
  audience text not null default 'all' check (audience in ('all', 'staff', 'parents')),
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (end_date >= start_date)
);
create index school_events_dates on school_events (start_date, end_date);

-- ── leave requests (parent → class teachers / principal) ──
create table leave_requests (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  from_date date not null,
  to_date date not null,
  reason text not null,
  requested_by uuid references users(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  decided_by uuid references users(id) on delete set null,
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz not null default now(),
  check (to_date >= from_date)
);
create index leave_requests_student on leave_requests (student_id, from_date);

-- ── parent–teacher messages ──
create table message_threads (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,  -- the child the conversation is about
  parent_id uuid not null references users(id) on delete cascade,
  staff_id uuid not null references users(id) on delete cascade,
  subject text not null,
  last_at timestamptz not null default now(),
  parent_unread int not null default 0,
  staff_unread int not null default 0,
  created_at timestamptz not null default now()
);
create index message_threads_staff on message_threads (staff_id, last_at);
create index message_threads_parent on message_threads (parent_id, last_at);

create table messages (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  thread_id uuid not null references message_threads(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  sender_id uuid references users(id) on delete set null,
  body text not null,
  created_at timestamptz not null default now()
);
create index messages_thread on messages (thread_id, created_at);

do $$
declare t text;
begin
  foreach t in array array['exams', 'exam_papers', 'exam_marks', 'timetable_slots', 'school_events', 'leave_requests', 'message_threads', 'messages'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (institution_id = (select app.iid())) with check (institution_id = (select app.iid()))', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;
  foreach t in array array['exam_marks', 'leave_requests', 'message_threads', 'messages'] loop
    execute format($p$create policy learner_privacy on %I as restrictive
      using ((select app.role()) not in ('student', 'parent') or app.can_see_student(student_id))$p$, t);
  end loop;
end $$;

-- Parents and students only ever see marks of published examinations.
create policy published_only on exam_marks as restrictive
  using ((select app.role()) not in ('student', 'parent')
         or exists (select 1 from exam_papers p join exams e on e.id = p.exam_id where p.id = paper_id and e.status = 'published'));
grant usage on all sequences in schema public to app_user;
