import React, { useEffect, useState } from 'react';
import { Calendar, Trash2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  deleteCalendarEntry,
  listCalendarEntries,
  upsertCalendarEntry,
} from '../data/repository';
import { formatDisplayDateDDMMYYYY, getCurrentDateInTimezone } from '../domain/date';
import { useRollio } from '../context/RollioContext';
import type { AcademicCalendarEntry, FacultyClass } from '../domain/types';

interface AcademicCalendarModalProps {
  open: boolean;
  onClose: () => void;
  classInfo: FacultyClass;
}

export const AcademicCalendarModal: React.FC<AcademicCalendarModalProps> = ({
  open,
  onClose,
  classInfo,
}) => {
  const { ownerId, preferences, showToast } = useRollio();
  const [entries, setEntries] = useState<AcademicCalendarEntry[]>([]);
  const [date, setDate] = useState(() => getCurrentDateInTimezone(preferences.timezone));
  const [isWorkingDay, setIsWorkingDay] = useState(true);
  const [dayOrder, setDayOrder] = useState<number>(1);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    const list = await listCalendarEntries(ownerId, classInfo.id);
    setEntries(list);
  };

  useEffect(() => {
    if (open) void load();
  }, [open, classInfo.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await upsertCalendarEntry(
        ownerId,
        classInfo.id,
        date,
        isWorkingDay,
        isWorkingDay ? dayOrder : null,
      );
      await load();
      showToast({ message: `Saved calendar for ${formatDisplayDateDDMMYYYY(date)}`, tone: 'success' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Academic Calendar"
      subtitle={`${classInfo.name} • ${classInfo.dayOrderCycle}-Day Order Cycle`}
    >
      <div className="space-y-4">
        <form onSubmit={handleSave} className="space-y-3 p-3.5 rounded-2xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Date
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Day Order
              </label>
              <select
                disabled={!isWorkingDay}
                value={dayOrder}
                onChange={(e) => setDayOrder(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm disabled:opacity-50"
              >
                {Array.from({ length: classInfo.dayOrderCycle }, (_, i) => i + 1).map((d) => (
                  <option key={d} value={d}>
                    Day Order {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer">
              <input
                type="checkbox"
                checked={isWorkingDay}
                onChange={(e) => setIsWorkingDay(e.target.checked)}
              />
              <span>Working Day</span>
            </label>

            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold hover:bg-[var(--rollio-forest-hover)] transition"
            >
              {saving ? 'Saving…' : 'Set Date'}
            </button>
          </div>
        </form>

        <div className="space-y-2">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Configured Dates
          </h3>
          {entries.length === 0 ? (
            <div className="p-4 rounded-xl border border-[var(--border-subtle)] text-center text-xs text-[var(--text-secondary)]">
              <Calendar className="w-5 h-5 mx-auto mb-1.5 opacity-60" />
              No academic calendar dates configured yet. Day orders will prompt for manual selection.
            </div>
          ) : (
            <div className="max-h-56 overflow-y-auto rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {entries.map((entry) => (
                <div key={entry.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <span className="font-semibold tabular-nums">
                      {formatDisplayDateDDMMYYYY(entry.calendarDate)}
                    </span>
                    <span className="ml-2 text-[var(--text-secondary)]">
                      {entry.isWorkingDay ? `Day Order ${entry.dayOrder ?? '-'}` : 'Holiday / Non-working'}
                    </span>
                  </div>
                  <button
                    type="button"
                    aria-label="Remove calendar entry"
                    onClick={async () => {
                      await deleteCalendarEntry(ownerId, entry.id);
                      await load();
                    }}
                    className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--state-absent-text)] hover:bg-[var(--state-absent-bg)] transition"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ModalDialog>
  );
};
