-- Rollio Phase 1: Row Level Security Policies & Transactional RPCs

-- Enable RLS on all user/student tables
alter table public.profiles enable row level security;
alter table public.classes enable row level security;
alter table public.students enable row level security;
alter table public.class_enrollments enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.academic_calendar enable row level security;
alter table public.message_templates enable row level security;
alter table public.user_preferences enable row level security;

-- Helper function to check class ownership cleanly inside policies
create or replace function public.is_class_owner(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.classes c
    where c.id = p_class_id
      and c.owner_id = auth.uid()
  );
$$;

-- Profiles policies
create policy "profiles_select_own" on public.profiles
  for select using (id = auth.uid());
create policy "profiles_insert_own" on public.profiles
  for insert with check (id = auth.uid());
create policy "profiles_update_own" on public.profiles
  for update using (id = auth.uid()) with check (id = auth.uid());

-- Classes policies
create policy "classes_select_own" on public.classes
  for select using (owner_id = auth.uid());
create policy "classes_insert_own" on public.classes
  for insert with check (owner_id = auth.uid());
create policy "classes_update_own" on public.classes
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "classes_delete_own" on public.classes
  for delete using (owner_id = auth.uid());

-- Students policies
create policy "students_select_own" on public.students
  for select using (owner_id = auth.uid());
create policy "students_insert_own" on public.students
  for insert with check (owner_id = auth.uid());
create policy "students_update_own" on public.students
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "students_delete_own" on public.students
  for delete using (owner_id = auth.uid());

-- Class enrollments policies (must own both class and student)
create policy "enrollments_select_own" on public.class_enrollments
  for select using (public.is_class_owner(class_id));
create policy "enrollments_insert_own" on public.class_enrollments
  for insert with check (
    public.is_class_owner(class_id)
    and exists (
      select 1 from public.students s
      where s.id = student_id and s.owner_id = auth.uid()
    )
  );
create policy "enrollments_update_own" on public.class_enrollments
  for update using (public.is_class_owner(class_id))
  with check (public.is_class_owner(class_id));
create policy "enrollments_delete_own" on public.class_enrollments
  for delete using (public.is_class_owner(class_id));

-- Attendance sessions policies
create policy "sessions_select_own" on public.attendance_sessions
  for select using (public.is_class_owner(class_id));
create policy "sessions_insert_own" on public.attendance_sessions
  for insert with check (public.is_class_owner(class_id));
create policy "sessions_update_own" on public.attendance_sessions
  for update using (public.is_class_owner(class_id))
  with check (public.is_class_owner(class_id));
create policy "sessions_delete_own" on public.attendance_sessions
  for delete using (public.is_class_owner(class_id));

-- Attendance records policies
create policy "records_select_own" on public.attendance_records
  for select using (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.is_class_owner(s.class_id)
    )
  );
create policy "records_insert_own" on public.attendance_records
  for insert with check (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.is_class_owner(s.class_id)
    )
    and exists (
      select 1 from public.class_enrollments e
      join public.attendance_sessions s on s.id = session_id
      where e.id = enrollment_id and e.class_id = s.class_id
    )
  );
create policy "records_update_own" on public.attendance_records
  for update using (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.is_class_owner(s.class_id)
    )
  )
  with check (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.is_class_owner(s.class_id)
    )
  );
create policy "records_delete_own" on public.attendance_records
  for delete using (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.is_class_owner(s.class_id)
    )
  );

-- Academic calendar policies
create policy "calendar_select_own" on public.academic_calendar
  for select using (public.is_class_owner(class_id));
create policy "calendar_insert_own" on public.academic_calendar
  for insert with check (public.is_class_owner(class_id));
create policy "calendar_update_own" on public.academic_calendar
  for update using (public.is_class_owner(class_id))
  with check (public.is_class_owner(class_id));
create policy "calendar_delete_own" on public.academic_calendar
  for delete using (public.is_class_owner(class_id));

-- Message templates policies
create policy "templates_select_own" on public.message_templates
  for select using (owner_id = auth.uid());
create policy "templates_insert_own" on public.message_templates
  for insert with check (owner_id = auth.uid());
create policy "templates_update_own" on public.message_templates
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "templates_delete_own" on public.message_templates
  for delete using (owner_id = auth.uid());

-- User preferences policies
create policy "preferences_select_own" on public.user_preferences
  for select using (owner_id = auth.uid());
create policy "preferences_insert_own" on public.user_preferences
  for insert with check (owner_id = auth.uid());
create policy "preferences_update_own" on public.user_preferences
  for update using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- Auto-provision profile & preferences on signup
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;

  insert into public.user_preferences (owner_id)
  values (new.id)
  on conflict (owner_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Transactional RPC: Save finalized attendance session + all records atomically
create or replace function public.save_attendance_session(
  p_session_id uuid,
  p_class_id uuid,
  p_attendance_date date,
  p_session_type text,
  p_day_order integer,
  p_semester_snapshot text,
  p_class_name_snapshot text,
  p_od_policy_snapshot text,
  p_finalized_at timestamptz,
  p_records jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_session_id uuid;
  v_record jsonb;
  v_enrollment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_class_owner(p_class_id) then
    raise exception 'Forbidden: class does not belong to current user';
  end if;

  if p_records is null or jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) = 0 then
    raise exception 'Cannot finalize an attendance session with zero records';
  end if;

  insert into public.attendance_sessions (
    id,
    class_id,
    attendance_date,
    session_type,
    day_order,
    session_status,
    semester_snapshot,
    class_name_snapshot,
    od_policy_snapshot,
    finalized_at
  )
  values (
    coalesce(p_session_id, gen_random_uuid()),
    p_class_id,
    p_attendance_date,
    p_session_type,
    p_day_order,
    'FINALIZED',
    p_semester_snapshot,
    p_class_name_snapshot,
    p_od_policy_snapshot,
    coalesce(p_finalized_at, timezone('utc', now()))
  )
  on conflict (class_id, attendance_date, session_type)
  do update set
    day_order = excluded.day_order,
    session_status = 'FINALIZED',
    semester_snapshot = excluded.semester_snapshot,
    class_name_snapshot = excluded.class_name_snapshot,
    od_policy_snapshot = excluded.od_policy_snapshot,
    finalized_at = excluded.finalized_at
  returning id into v_session_id;

  -- Remove stale records if editing an existing session, then insert current snapshot atomically
  delete from public.attendance_records
  where session_id = v_session_id
    and enrollment_id not in (
      select (elem ->> 'enrollment_id')::uuid
      from jsonb_array_elements(p_records) as elem
    );

  for v_record in select * from jsonb_array_elements(p_records)
  loop
    v_enrollment_id := (v_record ->> 'enrollment_id')::uuid;

    if not exists (
      select 1 from public.class_enrollments e
      where e.id = v_enrollment_id and e.class_id = p_class_id
    ) then
      raise exception 'Invalid enrollment % for class %', v_enrollment_id, p_class_id;
    end if;

    insert into public.attendance_records (
      id,
      session_id,
      enrollment_id,
      student_name_snapshot,
      roll_number_snapshot,
      attendance_status
    )
    values (
      coalesce((v_record ->> 'id')::uuid, gen_random_uuid()),
      v_session_id,
      v_enrollment_id,
      v_record ->> 'student_name_snapshot',
      v_record ->> 'roll_number_snapshot',
      v_record ->> 'attendance_status'
    )
    on conflict (session_id, enrollment_id)
    do update set
      student_name_snapshot = excluded.student_name_snapshot,
      roll_number_snapshot = excluded.roll_number_snapshot,
      attendance_status = excluded.attendance_status;
  end loop;

  return v_session_id;
end;
$$;
