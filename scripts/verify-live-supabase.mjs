/**
 * Live Supabase Security, Sync & Multi-Device Verification Script.
 * Reads VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY, and optional
 * TEST_FACULTY_A_EMAIL / TEST_FACULTY_A_PASSWORD / TEST_FACULTY_B_EMAIL / TEST_FACULTY_B_PASSWORD
 * from .env.local or process.env.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';

function loadEnvLocal() {
  const envPath = path.join(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return {};
  const raw = fs.readFileSync(envPath, 'utf8');
  const out = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      out[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return out;
}

const env = { ...loadEnvLocal(), ...process.env };
const url = env.VITE_SUPABASE_URL;
const key = env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_ANON_KEY;

if (!url || !key) {
  console.log('BLOCKED: VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY not configured in .env.local.');
  process.exit(2);
}

const clientAnon = createClient(url, key, { auth: { persistSession: false } });
const clientA = createClient(url, key, { auth: { persistSession: false } });
const clientADevice2 = createClient(url, key, { auth: { persistSession: false } });
const clientB = createClient(url, key, { auth: { persistSession: false } });

const pass = 'RollioTest!2026';

async function main() {
  console.log('1. Testing unauthenticated access denial (reads & writes) across private tables...');
  const privateTables = [
    'profiles',
    'classes',
    'students',
    'class_enrollments',
    'attendance_sessions',
    'attendance_records',
    'academic_calendar',
    'message_templates',
    'user_preferences',
  ];
  for (const table of privateTables) {
    const { data, error } = await clientAnon.from(table).select('*').limit(1);
    if (!error && data && data.length > 0) {
      throw new Error(`SECURITY FAILURE: Unauthenticated anon read returned rows from ${table}!`);
    }
  }
  const { error: anonInsertErr } = await clientAnon
    .from('classes')
    .insert({ owner_id: '00000000-0000-0000-0000-000000000000', name: 'Anon Hack' });
  if (!anonInsertErr) {
    throw new Error('SECURITY FAILURE: Unauthenticated anon insert into classes succeeded!');
  }
  console.log('   PASS: Anon reads & writes denied on all private tables.');

  if (!env.TEST_FACULTY_A_EMAIL || !env.TEST_FACULTY_A_PASSWORD || !env.TEST_FACULTY_B_EMAIL || !env.TEST_FACULTY_B_PASSWORD) {
    console.log(
      'BLOCKED: Missing TEST_FACULTY_A_EMAIL, TEST_FACULTY_A_PASSWORD, TEST_FACULTY_B_EMAIL, or TEST_FACULTY_B_PASSWORD in .env.local (and Supabase Auth signup rate limit prevents creating fresh users on the fly).',
    );
    process.exit(2);
  }

  console.log('2. Signing in confirmed Faculty A & Faculty B + testing sign-out & session restoration...');
  const signA = await clientA.auth.signInWithPassword({
    email: env.TEST_FACULTY_A_EMAIL,
    password: env.TEST_FACULTY_A_PASSWORD,
  });
  const signB = await clientB.auth.signInWithPassword({
    email: env.TEST_FACULTY_B_EMAIL,
    password: env.TEST_FACULTY_B_PASSWORD,
  });
  if (signA.error || signB.error || !signA.data.session || !signB.data.session) {
    throw new Error(`Test account sign-in failed: ${signA.error?.message || signB.error?.message}`);
  }

  // Test signOut + restore via second signIn
  await clientA.auth.signOut();
  const reSignA = await clientA.auth.signInWithPassword({
    email: env.TEST_FACULTY_A_EMAIL,
    password: env.TEST_FACULTY_A_PASSWORD,
  });
  if (reSignA.error || !reSignA.data.session) {
    throw new Error(`Faculty A session restoration failed: ${reSignA.error?.message}`);
  }
  const userA = reSignA.data.user.id;
  const userB = signB.data.user.id;
  console.log('   PASS: Faculty A & B authenticated and session restored.');

  // Clean up any leftover synthetic test classes from previous runs
  await clientA.from('classes').delete().eq('owner_id', userA).like('name', 'Verify Live %');
  await clientB.from('classes').delete().eq('owner_id', userB).like('name', 'Verify Live %');

  console.log('3. Testing class, student, calendar, preference & transactional RPC attendance save...');
  const { data: clsA, error: clsAErr } = await clientA
    .from('classes')
    .insert({ owner_id: userA, name: 'Verify Live Class A', semester_type: 'Even' })
    .select()
    .single();
  if (clsAErr) throw clsAErr;

  const { data: stA, error: stAErr } = await clientA
    .from('students')
    .insert({ owner_id: userA, full_name: 'Synthetic Student A1' })
    .select()
    .single();
  if (stAErr) throw stAErr;

  const { data: enA, error: enAErr } = await clientA
    .from('class_enrollments')
    .insert({ class_id: clsA.id, student_id: stA.id, roll_number: '01' })
    .select()
    .single();
  if (enAErr) throw enAErr;

  const { error: calAErr } = await clientA.from('academic_calendar').upsert({
    class_id: clsA.id,
    calendar_date: '2026-12-03',
    is_working_day: true,
    day_order: 4,
  });
  if (calAErr) throw calAErr;

  const { error: prefAErr } = await clientA.from('user_preferences').upsert({
    owner_id: userA,
    theme: 'dark',
    timezone: 'Asia/Kolkata',
    od_policy: 'COUNT_AS_PRESENT',
  });
  if (prefAErr) throw prefAErr;

  const { data: rpcAData, error: rpcAErr } = await clientA.rpc('save_attendance_session', {
    p_session_id: null,
    p_class_id: clsA.id,
    p_attendance_date: '2026-12-03',
    p_session_type: 'FN',
    p_day_order: 4,
    p_semester_snapshot: 'Even Sem',
    p_class_name_snapshot: 'Verify Live Class A',
    p_od_policy_snapshot: 'COUNT_AS_PRESENT',
    p_finalized_at: new Date().toISOString(),
    p_records: [
      {
        enrollment_id: enA.id,
        student_name_snapshot: 'Synthetic Student A1',
        roll_number_snapshot: '01',
        attendance_status: 'ABSENT',
      },
    ],
    p_expected_revision: null,
  });
  if (rpcAErr) throw rpcAErr;
  const sessionAId = Array.isArray(rpcAData) ? rpcAData[0]?.session_id : rpcAData?.session_id;
  const rev1 = Array.isArray(rpcAData) ? rpcAData[0]?.revision : rpcAData?.revision;
  if (!sessionAId || rev1 !== 1) {
    throw new Error(`Unexpected RPC return: sessionId=${sessionAId}, rev=${rev1}`);
  }
  console.log('   PASS: Class, student, enrollment, calendar, preferences & RPC save (rev 1) succeeded.');

  console.log('4. Testing multi-device retrieval, editing, and revision conflict detection...');
  const signAD2 = await clientADevice2.auth.signInWithPassword({
    email: env.TEST_FACULTY_A_EMAIL,
    password: env.TEST_FACULTY_A_PASSWORD,
  });
  if (signAD2.error) throw signAD2.error;

  const { data: d2Sessions, error: d2Err } = await clientADevice2
    .from('attendance_sessions')
    .select('*, attendance_records(*)')
    .eq('id', sessionAId);
  if (d2Err || !d2Sessions || d2Sessions.length !== 1) {
    throw new Error('Multi-device retrieval failed for Faculty A Device 2');
  }

  // Device 2 edits session -> bumps revision to 2
  const { data: editData, error: editErr } = await clientADevice2.rpc('save_attendance_session', {
    p_session_id: sessionAId,
    p_class_id: clsA.id,
    p_attendance_date: '2026-12-03',
    p_session_type: 'FN',
    p_day_order: 4,
    p_semester_snapshot: 'Even Sem',
    p_class_name_snapshot: 'Verify Live Class A',
    p_od_policy_snapshot: 'COUNT_AS_PRESENT',
    p_finalized_at: new Date().toISOString(),
    p_records: [
      {
        enrollment_id: enA.id,
        student_name_snapshot: 'Synthetic Student A1',
        roll_number_snapshot: '01',
        attendance_status: 'ON_DUTY',
      },
    ],
    p_expected_revision: 1,
  });
  if (editErr) throw editErr;
  const rev2 = Array.isArray(editData) ? editData[0]?.revision : editData?.revision;
  if (rev2 !== 2) throw new Error(`Expected revision 2, got ${rev2}`);

  // Stale Device 1 tries to save with p_expected_revision=1 -> MUST reject with SYNC_CONFLICT!
  const { error: conflictErr } = await clientA.rpc('save_attendance_session', {
    p_session_id: sessionAId,
    p_class_id: clsA.id,
    p_attendance_date: '2026-12-03',
    p_session_type: 'FN',
    p_day_order: 4,
    p_semester_snapshot: 'Even Sem',
    p_class_name_snapshot: 'Verify Live Class A',
    p_od_policy_snapshot: 'COUNT_AS_PRESENT',
    p_finalized_at: new Date().toISOString(),
    p_records: [
      {
        enrollment_id: enA.id,
        student_name_snapshot: 'Synthetic Student A1',
        roll_number_snapshot: '01',
        attendance_status: 'PRESENT',
      },
    ],
    p_expected_revision: 1,
  });
  if (!conflictErr || !conflictErr.message.includes('SYNC_CONFLICT')) {
    throw new Error(`Expected SYNC_CONFLICT for stale revision, got: ${conflictErr?.message}`);
  }
  console.log('   PASS: Multi-device pull, revision bump, and stale SYNC_CONFLICT verified.');

  console.log('5. Testing bidirectional Faculty A <-> Faculty B RLS & RPC isolation...');
  const { data: clsB, error: clsBErr } = await clientB
    .from('classes')
    .insert({ owner_id: userB, name: 'Verify Live Class B', semester_type: 'Odd' })
    .select()
    .single();
  if (clsBErr) throw clsBErr;
  const { data: stB } = await clientB
    .from('students')
    .insert({ owner_id: userB, full_name: 'Synthetic Student B1' })
    .select()
    .single();
  const { data: enB } = await clientB
    .from('class_enrollments')
    .insert({ class_id: clsB.id, student_id: stB.id, roll_number: '01' })
    .select()
    .single();

  // Faculty B cannot read Faculty A
  const { data: bSeesA } = await clientB.from('classes').select('*').eq('id', clsA.id);
  if (bSeesA && bSeesA.length > 0) throw new Error('RLS BREACH: Faculty B read Faculty A class!');
  const { data: bSeesRecords } = await clientB
    .from('attendance_records')
    .select('*')
    .eq('session_id', sessionAId);
  if (bSeesRecords && bSeesRecords.length > 0) {
    throw new Error('RLS BREACH: Faculty B read Faculty A attendance records!');
  }

  // Faculty B cannot call RPC on Faculty A class
  const { error: bRpcClassErr } = await clientB.rpc('save_attendance_session', {
    p_session_id: null,
    p_class_id: clsA.id,
    p_attendance_date: '2026-12-03',
    p_session_type: 'AN',
    p_day_order: 4,
    p_semester_snapshot: 'Even Sem',
    p_class_name_snapshot: 'Hijack',
    p_od_policy_snapshot: 'COUNT_AS_PRESENT',
    p_finalized_at: new Date().toISOString(),
    p_records: [
      {
        enrollment_id: enA.id,
        student_name_snapshot: 'Hijack',
        roll_number_snapshot: '01',
        attendance_status: 'ABSENT',
      },
    ],
    p_expected_revision: null,
  });
  if (!bRpcClassErr) throw new Error('RLS BREACH: Faculty B wrote to Faculty A class via RPC!');

  // Faculty B cannot inject Faculty A enrollment_id into Faculty B class RPC
  const { error: bRpcEnrollErr } = await clientB.rpc('save_attendance_session', {
    p_session_id: null,
    p_class_id: clsB.id,
    p_attendance_date: '2026-12-03',
    p_session_type: 'FN',
    p_day_order: 1,
    p_semester_snapshot: 'Odd Sem',
    p_class_name_snapshot: 'Verify Live Class B',
    p_od_policy_snapshot: 'COUNT_AS_PRESENT',
    p_finalized_at: new Date().toISOString(),
    p_records: [
      {
        enrollment_id: enB.id,
        student_name_snapshot: 'Synthetic Student B1',
        roll_number_snapshot: '01',
        attendance_status: 'PRESENT',
      },
      {
        enrollment_id: enA.id,
        student_name_snapshot: 'Injected A',
        roll_number_snapshot: '99',
        attendance_status: 'ABSENT',
      },
    ],
    p_expected_revision: null,
  });
  if (!bRpcEnrollErr) {
    throw new Error('RLS BREACH: Faculty B injected Faculty A enrollment_id into RPC!');
  }

  // Reverse: Faculty A cannot read or delete Faculty B
  const { data: aSeesB } = await clientA.from('classes').select('*').eq('id', clsB.id);
  if (aSeesB && aSeesB.length > 0) throw new Error('RLS BREACH: Faculty A read Faculty B class!');
  await clientA.from('classes').delete().eq('id', clsB.id);
  const { data: bStillExists } = await clientB.from('classes').select('*').eq('id', clsB.id);
  if (!bStillExists || bStillExists.length !== 1) {
    throw new Error('RLS BREACH: Faculty A deleted Faculty B class!');
  }
  console.log('   PASS: Bidirectional RLS and cross-account RPC enrollment injection blocked.');

  console.log('6. Testing attendance deletion & cleanup...');
  const { error: delSessErr } = await clientA
    .from('attendance_sessions')
    .delete()
    .eq('id', sessionAId);
  if (delSessErr) throw delSessErr;
  await clientA.from('classes').delete().eq('id', clsA.id);
  await clientA.from('students').delete().eq('id', stA.id);
  await clientB.from('classes').delete().eq('id', clsB.id);
  await clientB.from('students').delete().eq('id', stB.id);
  await clientA.auth.signOut();
  await clientADevice2.auth.signOut();
  await clientB.auth.signOut();

  console.log('ALL LIVE SUPABASE INTEGRATION & SECURITY CHECKS PASSED.');
}

main().catch((err) => {
  console.error('LIVE SUPABASE CHECK FAILED:', err);
  process.exit(1);
});
