import React, { useRef } from 'react';
import type { AttendanceStatus, GridDensity, RosterStudent } from '../domain/types';

interface RollNumberTileProps {
  student: RosterStudent;
  status: AttendanceStatus;
  showName: boolean;
  density?: GridDensity;
  onTap: (enrollmentId: string) => void;
  onLongPress: (student: RosterStudent) => void;
}

const LONG_PRESS_MS = 470;
const MOVE_CANCEL_PX = 8;

const RollNumberTileInner: React.FC<RollNumberTileProps> = ({
  student,
  status,
  showName,
  density = 'comfortable',
  onTap,
  onLongPress,
}) => {
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');
  const longPressTriggeredRef = useRef(false);
  const suppressNextClickUntilRef = useRef(0);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    lastPointerTypeRef.current = e.pointerType;
    longPressTriggeredRef.current = false;
    startPosRef.current = { x: e.clientX, y: e.clientY };

    clearTimer();
    timerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      suppressNextClickUntilRef.current = Date.now() + 450;
      timerRef.current = null;
      onLongPress(student);
    }, LONG_PRESS_MS);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!startPosRef.current || timerRef.current === null) return;
    const dx = e.clientX - startPosRef.current.x;
    const dy = e.clientY - startPosRef.current.y;
    if (Math.hypot(dx, dy) > MOVE_CANCEL_PX) {
      clearTimer();
      startPosRef.current = null;
    }
  };

  const handlePointerUpOrCancel = () => {
    clearTimer();
    startPosRef.current = null;
  };

  const handleClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (longPressTriggeredRef.current || Date.now() < suppressNextClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
      longPressTriggeredRef.current = false;
      return;
    }
    onTap(student.enrollmentId);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'i' || e.key === 'I' || (e.shiftKey && e.key === 'Enter')) {
      e.preventDefault();
      onLongPress(student);
    }
  };

  const stateClasses =
    status === 'ABSENT'
      ? 'bg-[var(--state-absent-bg)] border-[var(--state-absent-border)] text-[var(--state-absent-text)] font-bold'
      : status === 'ON_DUTY'
        ? 'bg-[var(--state-od-bg)] border-[var(--state-od-border)] text-[var(--state-od-text)] font-bold'
        : 'bg-[var(--state-present-bg)] border-[var(--state-present-border)] text-[var(--state-present-text)] font-semibold hover:bg-[var(--bg-interactive-hover)]';

  const statusLabel =
    status === 'ABSENT' ? 'Absent' : status === 'ON_DUTY' ? 'On Duty' : 'Present';

  return (
    <button
      type="button"
      data-testid={`roll-tile-${student.rollNumber}`}
      data-status={status}
      aria-label={`Roll ${student.rollNumber}, ${student.fullName}, ${statusLabel}. Tap to change status, hold or press I for details.`}
      aria-pressed={status !== 'PRESENT'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      onContextMenu={(e) => {
        if (longPressTriggeredRef.current || lastPointerTypeRef.current !== 'mouse') {
          e.preventDefault();
        }
      }}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      className={`roll-tile relative ${
        density === 'compact' ? 'min-h-[44px] py-1' : 'min-h-[48px] sm:min-h-[52px] py-1.5'
      } w-full rounded-xl border px-1 flex flex-col items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--border-focus)] ${stateClasses}`}
    >
      {/* Non-color status indicator */}
      {status === 'ABSENT' && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-2 text-[9px] font-bold leading-none uppercase tracking-tight opacity-85"
        >
          A
        </span>
      )}
      {status === 'ON_DUTY' && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 right-1.5 text-[9px] font-bold leading-none uppercase tracking-tight opacity-90"
        >
          OD
        </span>
      )}

      <span
        className={`${
          density === 'compact' ? 'text-[15px]' : 'text-base sm:text-[17px]'
        } max-w-full px-0.5 truncate leading-none tabular-nums tracking-tight text-center`}
      >
        {student.rollNumber}
      </span>

      {showName && (
        <span className="mt-1 w-full truncate text-[10px] leading-tight font-normal opacity-85 px-0.5">
          {student.fullName}
        </span>
      )}
    </button>
  );
};

export const RollNumberTile = React.memo(RollNumberTileInner);
