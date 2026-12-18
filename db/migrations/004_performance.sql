-- RLS performance: wrap the session-setting helpers in scalar sub-selects so Postgres evaluates
-- them once per query (InitPlan) instead of once per row, and let staff skip the per-row learner
-- check entirely. Same rules as before, just cheaper. Plus indexes for the hot lookups.
do $$
declare t text;
begin
  foreach t in array array[
    'branches', 'users', 'sections', 'student_profiles', 'subjects', 'topics',
    'teacher_assignments', 'course_outcomes', 'program_outcomes', 'co_po_map', 'materials',
    'questions', 'assessments', 'assessment_questions', 'syllabus_progress', 'copilot_docs',
    'notifications', 'audit_log', 'fee_invoices', 'attendance',
    'attempts', 'responses', 'tutor_sessions', 'tutor_messages', 'notices', 'payments'
  ] loop
    execute format('drop policy if exists tenant_isolation on %I', t);
    execute format('create policy tenant_isolation on %I using (institution_id = (select app.iid())) with check (institution_id = (select app.iid()))', t);
  end loop;
  foreach t in array array['attempts', 'responses', 'tutor_sessions', 'tutor_messages', 'attendance', 'fee_invoices', 'payments'] loop
    execute format('drop policy if exists learner_privacy on %I', t);
    execute format($p$create policy learner_privacy on %I as restrictive
      using ((select app.role()) not in ('student', 'parent') or app.can_see_student(student_id))$p$, t);
  end loop;
end $$;

drop policy if exists own_institution on institutions;
create policy own_institution on institutions using (id = (select app.iid()));

create index if not exists responses_topic on responses (topic_id, student_id);
create index if not exists responses_answered on responses (answered_at);
create index if not exists attempts_student on attempts (student_id, submitted_at);
create index if not exists attendance_student on attendance (student_id, date);
create index if not exists attendance_section on attendance (section_id, date);
create index if not exists tutor_messages_student on tutor_messages (student_id, created_at);
create index if not exists student_profiles_section on student_profiles (section_id);
create index if not exists student_profiles_guardian on student_profiles (guardian_id);
create index if not exists fee_invoices_student on fee_invoices (student_id, status);
create index if not exists questions_subject on questions (subject_id, status);
create index if not exists topics_subject on topics (subject_id, parent_id);
create index if not exists teacher_assignments_section on teacher_assignments (section_id, subject_id);
create index if not exists notifications_recipient on notifications (recipient_id, created_at);
