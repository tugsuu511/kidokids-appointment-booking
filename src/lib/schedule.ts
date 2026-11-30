/** Weekday labels indexed like Date#getUTCDay (0 = Sunday). */
export const weekdayLabels = ["Ням", "Даваа", "Мягмар", "Лхагва", "Пүрэв", "Баасан", "Бямба"] as const;
/** Monday-first display order used by schedule editors. */
export const weekdayDisplayOrder = [1, 2, 3, 4, 5, 6, 0] as const;

export type ScheduleWindow = { startTime: string; endTime: string };
export type ScheduleRow = ScheduleWindow & { dayOfWeek: number; isActive: boolean };

/**
 * A doctor's hours for one day. `configured: false` means the clinic has not
 * set any hours for this doctor yet, so bookings are not restricted.
 */
export type WorkingHours = { configured: boolean; windows: ScheduleWindow[] };
export const unrestrictedHours: WorkingHours = { configured: false, windows: [] };

export const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Appointment dates are stored as UTC midnight of the Ulaanbaatar calendar day. */
export function dayOfWeekForDate(value: string) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

export function workingHoursForDay(schedules: ScheduleRow[], dayOfWeek: number): WorkingHours {
  if (schedules.length === 0) return { configured: false, windows: [] };
  return {
    configured: true,
    windows: schedules
      .filter((schedule) => schedule.isActive && schedule.dayOfWeek === dayOfWeek)
      .map(({ startTime, endTime }) => ({ startTime, endTime }))
      .sort((a, b) => a.startTime.localeCompare(b.startTime)),
  };
}

/** HH:MM strings compare correctly as text. */
export function isWithinWorkingHours(hours: WorkingHours, startTime: string, endTime: string) {
  if (!hours.configured) return true;
  return hours.windows.some((window) => window.startTime <= startTime && endTime <= window.endTime);
}

export function describeWorkingHours(hours: WorkingHours) {
  if (!hours.configured) return "Хуваарь тохируулаагүй";
  if (hours.windows.length === 0) return "Энэ өдөр ажиллахгүй";
  return hours.windows.map((window) => `${window.startTime}–${window.endTime}`).join(", ");
}

/** Returns an error message, or null when the windows are valid and do not overlap. */
export function validateScheduleWindows(rows: Omit<ScheduleRow, "isActive">[]) {
  for (const row of rows) {
    if (!Number.isInteger(row.dayOfWeek) || row.dayOfWeek < 0 || row.dayOfWeek > 6) return "Гараг буруу байна.";
    if (!timePattern.test(row.startTime) || !timePattern.test(row.endTime)) return "Цагийг ЦЦ:ММ хэлбэрээр оруулна уу.";
    if (row.startTime >= row.endTime) return `${weekdayLabels[row.dayOfWeek]}: дуусах цаг эхлэх цагаас хойш байх ёстой.`;
  }
  for (const day of new Set(rows.map((row) => row.dayOfWeek))) {
    const windows = rows.filter((row) => row.dayOfWeek === day).sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (let index = 1; index < windows.length; index += 1) {
      if (windows[index].startTime < windows[index - 1].endTime) return `${weekdayLabels[day]}: цагийн интервалууд давхцаж байна.`;
    }
  }
  return null;
}
