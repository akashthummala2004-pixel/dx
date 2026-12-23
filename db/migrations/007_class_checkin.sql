-- Self check-in attendance for colleges: the lecturer shows a rotating QR code on the projector,
-- each student takes a live selfie, shares location and scans the code. Every check-in is tied to a
-- class session (subject + Theory / Practical / Tutorial), which feeds subject-wise attendance %.
-- The day-level `attendance` register is untouched.

alter table institutions add column if not exists self_checkin boolean not null default false;
update institutions set self_checkin = true where kind = 'college';

-- Optional campus geofence per branch / department. Null centre = location is recorded but not enforced.
alter table branches add column if not exists geo_lat double precision;
alter table branches add column if not exists geo_lng double precision;
alter table branches add column if not exists geo_radius_m int not null default 200 check (geo_radius_m between 30 and 5000);

create table class_sessions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  section_id uuid not null references sections(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  teacher_id uuid not null references users(id) on delete cascade,
  kind text not null check (kind in ('TR', 'PR', 'TU')),       -- theory lecture / practical (lab) / tutorial
  room text,
  secret text not null,                                         -- per-session key for the rotating QR; never sent to students
  started_at timestamptz not null default now(),
  ends_at timestamptz not null,                                 -- scanning window closes here
  closed_at timestamptz,
  created_at timestamptz not null default now()
);
create index class_sessions_section on class_sessions (section_id, started_at desc);
create index class_sessions_teacher on class_sessions (teacher_id, started_at desc);

create table session_checkins (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references institutions(id) on delete cascade,
  session_id uuid not null references class_sessions(id) on delete cascade,
  student_id uuid not null references users(id) on delete cascade,
  checked_at timestamptz not null default now(),
  method text not null default 'qr' check (method in ('qr', 'manual')),
  status text not null default 'present' check (status in ('present', 'review', 'rejected')),
  reasons text[] not null default '{}',                         -- why it needs review: location, shared phone…
  selfie text,                                                  -- small JPEG (data URL) from the live front camera
  lat double precision,
  lng double precision,
  accuracy_m double precision,
  distance_m double precision,                                  -- from the campus centre, when a geofence is set
  device text,                                                  -- random per-browser id, to spot one phone checking in many
  reviewed_by uuid references users(id) on delete set null,
  reviewed_at timestamptz,
  unique (session_id, student_id)
);
create index session_checkins_student on session_checkins (student_id, checked_at desc);

do $$
declare t text;
begin
  foreach t in array array['class_sessions', 'session_checkins'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy tenant_isolation on %I using (institution_id = (select app.iid())) with check (institution_id = (select app.iid()))', t);
    execute format('grant select, insert, update, delete on %I to app_user', t);
  end loop;
  execute $p$create policy learner_privacy on session_checkins as restrictive
    using ((select app.role()) not in ('student', 'parent') or app.can_see_student(student_id))$p$;
end $$;
grant usage on all sequences in schema public to app_user;
