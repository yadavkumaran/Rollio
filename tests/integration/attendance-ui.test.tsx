import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { RollNumberTile } from '../../src/components/RollNumberTile';
import { StudentDetailsSheet } from '../../src/components/StudentDetailsSheet';
import type { FacultyClass, RosterStudent } from '../../src/domain/types';

vi.mock('../../src/context/RollioContext', () => ({
  useRollio: () => ({ ownerId: 'local' }),
}));

vi.mock('../../src/data/repository', () => ({
  getStudentAttendanceHistory: vi.fn(async () => []),
}));

const sampleStudent: RosterStudent = {
  enrollmentId: 'e1',
  studentId: 's1',
  classId: 'c1',
  rollNumber: '04',
  fullName: 'Sathya sri',
  registerNumber: '24AIML004',
  enrolledAt: '2026-12-01T00:00:00Z',
  leftAt: null,
};

describe('RollNumberTile pointer interactions', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('toggles attendance on short tap without opening student details', () => {
    const onTap = vi.fn();
    const onLongPress = vi.fn();

    render(
      <RollNumberTile
        student={sampleStudent}
        status="PRESENT"
        showName={false}
        onTap={onTap}
        onLongPress={onLongPress}
      />,
    );

    const tile = screen.getByTestId('roll-tile-04');
    fireEvent.pointerDown(tile, { clientX: 10, clientY: 10, button: 0, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(120);
    });
    fireEvent.pointerUp(tile);
    fireEvent.click(tile);

    expect(onTap).toHaveBeenCalledTimes(1);
    expect(onTap).toHaveBeenCalledWith('e1');
    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('opens student details on 470ms long press and suppresses click toggle', () => {
    const onTap = vi.fn();
    const onLongPress = vi.fn();

    render(
      <RollNumberTile
        student={sampleStudent}
        status="PRESENT"
        showName={false}
        onTap={onTap}
        onLongPress={onLongPress}
      />,
    );

    const tile = screen.getByTestId('roll-tile-04');
    fireEvent.pointerDown(tile, { clientX: 20, clientY: 20, button: 0, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(480);
    });
    fireEvent.pointerUp(tile);
    fireEvent.click(tile);

    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onLongPress).toHaveBeenCalledWith(sampleStudent);
    expect(onTap).not.toHaveBeenCalled();
  });

  it('cancels long press when pointer moves during scroll', () => {
    const onTap = vi.fn();
    const onLongPress = vi.fn();

    render(
      <RollNumberTile
        student={sampleStudent}
        status="PRESENT"
        showName={false}
        onTap={onTap}
        onLongPress={onLongPress}
      />,
    );

    const tile = screen.getByTestId('roll-tile-04');
    fireEvent.pointerDown(tile, { clientX: 10, clientY: 10, button: 0, pointerType: 'touch' });
    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.pointerMove(tile, { clientX: 10, clientY: 32 });
    act(() => {
      vi.advanceTimersByTime(350);
    });
    fireEvent.pointerUp(tile);

    expect(onLongPress).not.toHaveBeenCalled();
  });

  it('supports keyboard I key to inspect student details without toggling', () => {
    const onTap = vi.fn();
    const onLongPress = vi.fn();

    render(
      <RollNumberTile
        student={sampleStudent}
        status="PRESENT"
        showName={false}
        onTap={onTap}
        onLongPress={onLongPress}
      />,
    );

    const tile = screen.getByTestId('roll-tile-04');
    fireEvent.keyDown(tile, { key: 'i' });

    expect(onLongPress).toHaveBeenCalledTimes(1);
    expect(onTap).not.toHaveBeenCalled();
  });

  it('displays only the short roll number in tiles while exposing both roll and register number in details sheet', async () => {
    const regStudent: RosterStudent = {
      enrollmentId: 'e12',
      studentId: 's12',
      classId: 'c1',
      rollNumber: '12',
      fullName: 'Priya D',
      registerNumber: '25AM012',
      enrolledAt: '2026-12-01T00:00:00Z',
      leftAt: null,
    };
    const classInfo: FacultyClass = {
      id: 'c1',
      ownerId: 'local',
      name: 'II AM',
      department: 'AIML',
      academicYear: '2026-2027',
      yearOfStudy: 2,
      section: 'A',
      semesterNumber: 4,
      semesterType: 'Even',
      sessionTypes: ['FN', 'AN'],
      dayOrderCycle: 6,
      description: '',
      archivedAt: null,
      createdAt: '2026-12-01T00:00:00Z',
      updatedAt: '2026-12-01T00:00:00Z',
    };

    render(
      <RollNumberTile
        student={regStudent}
        status="PRESENT"
        showName={false}
        onTap={vi.fn()}
        onLongPress={vi.fn()}
      />,
    );

    const tile = screen.getByTestId('roll-tile-12');
    expect(tile.textContent).toContain('12');
    expect(tile.textContent).not.toContain('25AM012');

    vi.useRealTimers();
    await act(async () => {
      render(
        <StudentDetailsSheet
          student={regStudent}
          classInfo={classInfo}
          currentStatus="ABSENT"
          odPolicy="COUNT_AS_PRESENT"
          onClose={vi.fn()}
          onSetStatus={vi.fn()}
        />,
      );
    });

    const sheet = screen.getByTestId('student-details-sheet');
    expect(sheet.textContent).toContain('Roll Number: 12');
    expect(sheet.textContent).toContain('Register Number: 25AM012');
    expect(sheet.textContent).toContain('Priya D');
    expect(sheet.textContent).toContain('II AM');
  });
});
