-- Fee structures (fee heads × instalments per class) and written assignments with
-- scanned / typed submissions, automatic marking and academic-integrity signals.

-- ── fee structures ──
create table fee_structures (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  branch_id uuid references branches(id) on delete cascade,     -- null = every branch
  name text not null,                                            -- "Class 8 · 2026-27"
  grade text,                                                    -- matches sections.grade; null = any
  academic_year text not null default '2026-27',
  created_by uuid references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table fee_structure_items (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  structure_id uuid not null references fee_structures(id) on delete cascade,
  head text not null,                                            -- "Tuition · Term 1"
  amount numeric not null check (amount > 0),
  due_date date not null,
  position int not null default 0
);
create index fee_structure_items_structure on fee_structure_items (structure_id, position);

alter table fee_invoices add column structure_id uuid references fee_structures(id) on delete set null;
create index fee_invoices_structure on fee_invoices (structure_id);

-- ── assignments ──
create table assignments (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  title text not null,
  instructions text not null,
  model_answer text,                                             -- key points / rubric used for marking
  max_marks numeric not null default 10 check (max_marks > 0),
  due_at timestamptz,
  status text not null default 'published' check (status in ('draft', 'published', 'closed')),
  created_by uuid not null references users(id),
  created_at timestamptz not null default now()
);
create index assignments_section on assignments (section_id, status);

create table submissions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  assignment_id uuid not null references assignments(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  content text not null,
  source text not null default 'typed' check (source in ('typed', 'scan')),
  filename text,
  pages int,
  submitted_by uuid references users(id) on delete set null,     -- the student, or the teacher who scanned it
  submitted_at timestamptz not null default now(),
  late boolean not null default false,
  -- automatic marking
  auto_marks numeric,
  auto_feedback text,
  -- integrity signals (never a verdict on their own)
  ai_score numeric,                                              -- 0..1 likelihood the text is AI-written
  ai_level text check (ai_level in ('low', 'medium', 'high', 'unknown')),
  ai_signals jsonb not null default '[]',
  similarity numeric,                                            -- highest overlap with a classmate, 0..1
  similar_to uuid references submissions(id) on delete set null,
  -- teacher review
  marks numeric,
  feedback text,
  status text not null default 'submitted' check (status in ('submitted', 'returned')),
  reviewed_by uuid references users(id) on delete set null,
  returned_at timestamptz,
  unique (assignment_id, student_id)
);
create index submissions_student on submissions (student_id, submitted_at);

do $$
declare t text;
begin
  foreach t in array array['fee_structures', 'fee_structure_items', 'assignments', 'submissions'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (institution_id = (select app.iid())) with check (institution_id = (select app.iid()))', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;
end $$;
create policy learner_privacy on submissions as restrictive
  using ((select app.role()) not in ('student', 'parent') or app.can_see_student(student_id));
grant usage on all sequences in schema public to app_user;
