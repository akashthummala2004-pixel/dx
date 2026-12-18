-- Questions imported from the built-in NCERT bank keep a stable reference so a chapter
-- can be imported again (e.g. after deleting drafts) without creating duplicates.
alter table questions drop constraint if exists questions_source_check;
alter table questions add constraint questions_source_check check (source in ('manual', 'ai', 'seed', 'ncert'));
alter table questions add column if not exists source_ref text;
create unique index if not exists questions_source_ref on questions (subject_id, source_ref) where source_ref is not null;
