-- Rollio Phase 1.5: Least-Privilege Grants, RLS Hardening, and Optimistic Concurrency
-- Required when Supabase Automatic API Grants for new tables are disabled.

-- 1. Add revision counter to attendance_sessions for multi-device conflict detection
alter table public.attendance_sessions
  add column if not exists revision integer not null default 1 check (revision >= 1);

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
  count(r.id) filter (where r.attendance_status = 'ON_DUTY')::integer as od_count,
  s.revision
from public.attendance_sessions s
left join public.attendance_records r on r.session_id = s.id
group by s.id;

-- 2. Harden helper functions & search_path
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create or replace function public.is_class_owner(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select auth.uid() is not null
    and exists (
      select 1
      from public.classes c
      where c.id = p_class_id
        and c.owner_id = auth.uid()
    );
$$;

-- 3. Tighten UPDATE RLS policies on enrollments and attendance_records
drop policy if exists "enrollments_update_own" on public.class_enrollments;
create policy "enrollments_update_own" on public.class_enrollments
  for update using (public.is_class_owner(class_id))
  with check (
    public.is_class_owner(class_id)
    and exists (
      select 1 from public.students s
      where s.id = student_id and s.owner_id = auth.uid()
    )
  );

drop policy if exists "records_insert_own" on public.attendance_records;
create policy "records_insert_own" on public.attendance_records
  for insert with check (
    exists (
      select 1 from public.attendance_sessions s
      where s.id = session_id and public.is_class_owner(s.class_id)
    )
    and exists (
      select 1
      from public.class_enrollments e
      join public.attendance_sessions s on s.id = session_id
      join public.students st on st.id = e.student_id
      where e.id = enrollment_id
        and e.class_id = s.class_id
        and st.owner_id = auth.uid()
    )
  );

drop policy if exists "records_update_own" on public.attendance_records;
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
    and exists (
      select 1
      from public.class_enrollments e
      join public.attendance_sessions s on s.id = session_id
      join public.students st on st.id = e.student_id
      where e.id = enrollment_id
        and e.class_id = s.class_id
        and st.owner_id = auth.uid()
    )
  );

-- 4. Harden transactional save_attendance_session RPC with revision check & roster integrity
drop function if exists public.save_attendance_session(uuid, uuid, date, text, integer, text, text, text, timestamptz, jsonb);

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
  p_records jsonb,
  p_expected_revision integer default null
)
returns table (session_id uuid, revision integer, updated_at timestamptz)
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_session_id uuid;
  v_existing_id uuid;
  v_existing_rev integer;
  v_new_rev integer;
  v_updated_at timestamptz;
  v_record jsonb;
  v_enrollment_id uuid;
  v_status text;
  v_total_records integer;
  v_distinct_enrollments integer;
  v_missing_active integer;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  if not public.is_class_owner(p_class_id) then
    raise exception 'Forbidden: class does not belong to current user';
  end if;

  if p_session_type not in ('FN', 'AN') then
    raise exception 'Invalid session_type: %', p_session_type;
  end if;

  if p_od_policy_snapshot not in ('COUNT_AS_PRESENT', 'EXCLUDE_FROM_CREDIT') then
    raise exception 'Invalid od_policy_snapshot: %', p_od_policy_snapshot;
  end if;

  if p_records is null or jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) = 0 then
    raise exception 'Cannot finalize an attendance session with zero records';
  end if;

  v_total_records := jsonb_array_length(p_records);

  select count(distinct (elem ->> 'enrollment_id')::uuid)
  into v_distinct_enrollments
  from jsonb_array_elements(p_records) as elem;

  if v_distinct_enrollments <> v_total_records then
    raise exception 'Duplicate enrollment_id entries in attendance payload';
  end if;

  -- Check existing session slot for conflict / optimistic concurrency
  select s.id, s.revision
  into v_existing_id, v_existing_rev
  from public.attendance_sessions s
  where s.class_id = p_class_id
    and s.attendance_date = p_attendance_date
    and s.session_type = p_session_type
  for update;

  if v_existing_id is not null then
    if p_session_id is not null and v_existing_id <> p_session_id then
      raise exception 'SYNC_CONFLICT: A finalized session already exists for this class, date, and session.';
    end if;
    if p_expected_revision is not null and v_existing_rev <> p_expected_revision then
      raise exception 'SYNC_CONFLICT: Session was updated on another device (expected rev %, remote rev %).', p_expected_revision, v_existing_rev;
    end if;
    v_new_rev := v_existing_rev + 1;

    update public.attendance_sessions
    set
      day_order = p_day_order,
      session_status = 'FINALIZED',
      semester_snapshot = p_semester_snapshot,
      class_name_snapshot = p_class_name_snapshot,
      od_policy_snapshot = p_od_policy_snapshot,
      finalized_at = coalesce(p_finalized_at, timezone('utc', now())),
      revision = v_new_rev
    where id = v_existing_id
    returning id, public.attendance_sessions.revision, public.attendance_sessions.updated_at
    into v_session_id, v_new_rev, v_updated_at;
  else
    -- New finalized session must account for all currently active enrollments in the class
    select count(*)
    into v_missing_active
    from public.class_enrollments e
    where e.class_id = p_class_id
      and e.left_at is null
      and not exists (
        select 1
        from jsonb_array_elements(p_records) as elem
        where (elem ->> 'enrollment_id')::uuid = e.id
      );

    if v_missing_active > 0 then
      raise exception 'Incomplete roster: % active enrollment(s) missing from finalized attendance', v_missing_active;
    end if;

    v_new_rev := 1;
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
      finalized_at,
      revision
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
      coalesce(p_finalized_at, timezone('utc', now())),
      v_new_rev
    )
    returning id, public.attendance_sessions.revision, public.attendance_sessions.updated_at
    into v_session_id, v_new_rev, v_updated_at;
  end if;

  delete from public.attendance_records
  where public.attendance_records.session_id = v_session_id
    and enrollment_id not in (
      select (elem ->> 'enrollment_id')::uuid
      from jsonb_array_elements(p_records) as elem
    );

  for v_record in select * from jsonb_array_elements(p_records)
  loop
    v_enrollment_id := (v_record ->> 'enrollment_id')::uuid;
    v_status := v_record ->> 'attendance_status';

    if v_status not in ('PRESENT', 'ABSENT', 'ON_DUTY') then
      raise exception 'Invalid attendance_status: %', v_status;
    end if;

    if not exists (
      select 1
      from public.class_enrollments e
      join public.students st on st.id = e.student_id
      where e.id = v_enrollment_id
        and e.class_id = p_class_id
        and st.owner_id = auth.uid()
    ) then
      raise exception 'Forbidden: enrollment % does not belong to current user class %', v_enrollment_id, p_class_id;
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
      v_status
    )
    on conflict (session_id, enrollment_id)
    do update set
      student_name_snapshot = excluded.student_name_snapshot,
      roll_number_snapshot = excluded.roll_number_snapshot,
      attendance_status = excluded.attendance_status;
  end loop;

  return query select v_session_id, v_new_rev, v_updated_at;
end;
$$;

-- 5. Least-privilege API grants (revoke from PUBLIC/anon; grant minimal rights to authenticated)
revoke all on schema public from anon;
grant usage on schema public to authenticated;

revoke all on public.profiles from public, anon, authenticated;
revoke all on public.classes from public, anon, authenticated;
revoke all on public.students from public, anon, authenticated;
revoke all on public.class_enrollments from public, anon, authenticated;
revoke all on public.attendance_sessions from public, anon, authenticated;
revoke all on public.attendance_records from public, anon, authenticated;
revoke all on public.academic_calendar from public, anon, authenticated;
revoke all on public.message_templates from public, anon, authenticated;
revoke all on public.user_preferences from public, anon, authenticated;
revoke all on public.attendance_session_summaries from public, anon, authenticated;

revoke all on function public.set_updated_at() from public, anon, authenticated;
revoke all on function public.handle_new_user() from public, anon, authenticated;
revoke all on function public.is_class_owner(uuid) from public, anon, authenticated;
revoke all on function public.save_attendance_session(
  uuid, uuid, date, text, integer, text, text, text, timestamptz, jsonb, integer
) from public, anon, authenticated;

grant select, insert, update on public.profiles to authenticated;
grant select, insert, update, delete on public.classes to authenticated;
grant select, insert, update, delete on public.students to authenticated;
grant select, insert, update, delete on public.class_enrollments to authenticated;
grant select, insert, update, delete on public.attendance_sessions to authenticated;
grant select, insert, update, delete on public.attendance_records to authenticated;
grant select, insert, update, delete on public.academic_calendar to authenticated;
grant select, insert, update, delete on public.message_templates to authenticated;
grant select, insert, update on public.user_preferences to authenticated;

grant select on public.attendance_session_summaries to authenticated;

grant execute on function public.is_class_owner(uuid) to authenticated;
grant execute on function public.save_attendance_session(
  uuid, uuid, date, text, integer, text, text, text, timestamptz, jsonb, integer
) to authenticated;
