import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { RollNumberTile } from '../../src/components/RollNumberTile';
import type { RosterStudent } from '../../src/domain/types';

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
});
