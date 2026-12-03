-- Rollio Phase 1: Initial Normalized PostgreSQL Schema
-- Run in Supabase SQL Editor or via Supabase CLI (`supabase db push`)

create extension if not exists pgcrypto;

-- 1. Server-managed updated_at trigger helper
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

-- 2. Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- 3. Classes
create table if not exists public.classes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  department text not null default '',
  academic_year text not null default '',
  year_of_study integer not null default 1 check (year_of_study >= 1 and year_of_study <= 6),
  section text not null default '',
  semester_number integer not null default 1 check (semester_number >= 1 and semester_number <= 12),
  semester_type text not null default 'Even' check (semester_type in ('Odd', 'Even')),
  session_types text[] not null default array['FN', 'AN']::text[],
  day_order_cycle integer not null default 6 check (day_order_cycle >= 1 and day_order_cycle <= 10),
  description text not null default '',
  archived_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_classes_owner_id on public.classes(owner_id);
create index if not exists idx_classes_owner_active on public.classes(owner_id) where archived_at is null;

create trigger trg_classes_updated_at
  before update on public.classes
  for each row execute function public.set_updated_at();

-- 4. Students
create table if not exists public.students (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  full_name text not null check (char_length(trim(full_name)) > 0),
  register_number text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_students_owner_id on public.students(owner_id);

create trigger trg_students_updated_at
  before update on public.students
  for each row execute function public.set_updated_at();

-- 5. Class Enrollments
create table if not exists public.class_enrollments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  roll_number text not null check (char_length(trim(roll_number)) > 0),
  enrolled_at timestamptz not null default timezone('utc', now()),
  left_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_enrollments_class_id on public.class_enrollments(class_id);
create index if not exists idx_enrollments_student_id on public.class_enrollments(student_id);
create unique index if not exists uq_active_class_roll
  on public.class_enrollments (class_id, lower(roll_number))
  where left_at is null;
create unique index if not exists uq_active_class_student
  on public.class_enrollments (class_id, student_id)
  where left_at is null;

create trigger trg_class_enrollments_updated_at
  before update on public.class_enrollments
  for each row execute function public.set_updated_at();

-- 6. Attendance Sessions (totals are never stored independently; derived from attendance_records)
create table if not exists public.attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  attendance_date date not null,
  session_type text not null check (session_type in ('FN', 'AN')),
  day_order integer check (day_order is null or (day_order >= 1 and day_order <= 15)),
  session_status text not null default 'FINALIZED' check (session_status in ('DRAFT', 'FINALIZED')),
  semester_snapshot text not null,
  class_name_snapshot text not null,
  od_policy_snapshot text not null default 'COUNT_AS_PRESENT' check (od_policy_snapshot in ('COUNT_AS_PRESENT', 'EXCLUDE_FROM_CREDIT')),
  finalized_at timestamptz,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_attendance_session_slot unique (class_id, attendance_date, session_type)
);

create index if not exists idx_attendance_sessions_class_date
  on public.attendance_sessions(class_id, attendance_date desc);

create trigger trg_attendance_sessions_updated_at
  before update on public.attendance_sessions
  for each row execute function public.set_updated_at();

-- 7. Attendance Records (roster snapshots preserve historical accuracy)
create table if not exists public.attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.attendance_sessions(id) on delete cascade,
  enrollment_id uuid not null references public.class_enrollments(id) on delete cascade,
  student_name_snapshot text not null,
  roll_number_snapshot text not null,
  attendance_status text not null check (attendance_status in ('PRESENT', 'ABSENT', 'ON_DUTY')),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_attendance_record_enrollment unique (session_id, enrollment_id)
);

create index if not exists idx_attendance_records_session_id on public.attendance_records(session_id);
create index if not exists idx_attendance_records_enrollment_id on public.attendance_records(enrollment_id);

create trigger trg_attendance_records_updated_at
  before update on public.attendance_records
  for each row execute function public.set_updated_at();

-- 8. Academic Calendar
create table if not exists public.academic_calendar (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  calendar_date date not null,
  is_working_day boolean not null default true,
  day_order integer check (day_order is null or (day_order >= 1 and day_order <= 15)),
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now()),
  constraint uq_academic_calendar_class_date unique (class_id, calendar_date)
);

create index if not exists idx_academic_calendar_class_date on public.academic_calendar(class_id, calendar_date);

create trigger trg_academic_calendar_updated_at
  before update on public.academic_calendar
  for each row execute function public.set_updated_at();

-- 9. Message Templates
create table if not exists public.message_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(trim(name)) > 0),
  template_content text not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists idx_message_templates_owner_id on public.message_templates(owner_id);

create trigger trg_message_templates_updated_at
  before update on public.message_templates
  for each row execute function public.set_updated_at();

-- 10. User Preferences
create table if not exists public.user_preferences (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  theme text not null default 'system' check (theme in ('light', 'dark', 'system')),
  timezone text not null default 'Asia/Kolkata',
  default_session text not null default 'AUTO' check (default_session in ('AUTO', 'FN', 'AN')),
  session_timings jsonb not null default '{"fnStart":"08:00","fnEnd":"12:59","anStart":"13:00","anEnd":"18:30"}'::jsonb,
  preferred_template text not null default 'college' check (preferred_template in ('college', 'professional', 'compact')),
  haptics_enabled boolean not null default true,
  od_policy text not null default 'COUNT_AS_PRESENT' check (od_policy in ('COUNT_AS_PRESENT', 'EXCLUDE_FROM_CREDIT')),
  show_names_in_grid boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger trg_user_preferences_updated_at
  before update on public.user_preferences
  for each row execute function public.set_updated_at();

-- 11. Derived View for Attendance Session Summaries
create or replace view public.attendance_session_summaries
with (security_invoker = true) as
select
  s.id,
  s.class_id,
  s.attendance_date,
  s.session_type,
  s.day_order,
  s.session_status,
  s.semester_snapshot,
  s.class_name_snapshot,
  s.od_policy_snapshot,
  s.finalized_at,
  count(r.id)::integer as on_roll_count,
  count(r.id) filter (where r.attendance_status = 'PRESENT')::integer as present_count,
  count(r.id) filter (where r.attendance_status = 'ABSENT')::integer as absent_count,
  count(r.id) filter (where r.attendance_status = 'ON_DUTY')::integer as od_count
from public.attendance_sessions s
left join public.attendance_records r on r.session_id = s.id
group by s.id;
