import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/data/db';
import {
  LOCAL_OWNER_ID,
  createClass,
  finalizeAttendanceSession,
  importStudentsBatch,
  listRoster,
} from '../../src/data/repository';
import { computeRosterSummary } from '../../src/domain/attendance';

describe('Scale tests for 1, 30, 65, 100, and 200 student rosters', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  for (const size of [1, 30, 65, 100, 200]) {
    it(`supports importing, loading, summarizing, and saving a ${size}-student class`, async () => {
      const cls = await createClass(LOCAL_OWNER_ID, { name: `Batch ${size}` });
      const rows = Array.from({ length: size }, (_, i) => ({
        rollNumber: String(i + 1).padStart(3, '0'),
        fullName: `Student ${i + 1}`,
      }));

      const importRes = await importStudentsBatch(LOCAL_OWNER_ID, cls.id, rows);
      expect(importRes.importedCount).toBe(size);

      const roster = await listRoster(LOCAL_OWNER_ID, cls.id);
      expect(roster).toHaveLength(size);

      const statusMap: Record<string, 'ABSENT' | 'ON_DUTY'> = {};
      if (roster[0]) statusMap[roster[0].enrollmentId] = 'ABSENT';
      if (roster[size - 1] && size > 1) statusMap[roster[size - 1]!.enrollmentId] = 'ON_DUTY';

      const t0 = performance.now();
      const summary = computeRosterSummary(roster, statusMap, 'COUNT_AS_PRESENT');
      const calcMs = performance.now() - t0;

      expect(summary.onRoll).toBe(size);
      expect(calcMs).toBeLessThan(20);

      const saved = await finalizeAttendanceSession({
        ownerId: LOCAL_OWNER_ID,
        classInfo: cls,
        attendanceDate: '2026-12-03',
        sessionType: 'FN',
        dayOrder: 1,
        odPolicy: 'COUNT_AS_PRESENT',
        roster,
        statusesByEnrollmentId: statusMap,
      });

      expect(saved.records).toHaveLength(size);
    });
  }
});
