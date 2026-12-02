import type { WorkingHours } from "@/lib/schedule";

export const defaultSlotMinutes = 30;

function minutesToTime(totalMinutes: number) {
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
}

/**
 * Fallback 30-minute start times (08:30–17:30), used only while a doctor's
 * hours are loading or when no schedule has been set for the doctor.
 */
export const timeSlots = Array.from({ length: 19 }, (_, index) => minutesToTime(8 * 60 + 30 + index * 30));

/**
 * Start times built from the doctor's saved hours for the day, so an evening
 * shift (e.g. 18:00–20:00) gets bookable slots and hours outside the shift are
 * not shown at all. Unconfigured schedules fall back to `timeSlots`.
 */
export function slotsForHours(hours: WorkingHours, stepMinutes = defaultSlotMinutes) {
  if (!hours.configured) return timeSlots;
  const starts = new Set<string>();
  for (const window of hours.windows) {
    const end = timeToMinutes(window.endTime);
    for (let minute = timeToMinutes(window.startTime); minute + stepMinutes <= end; minute += stepMinutes) {
      starts.add(minutesToTime(minute));
    }
  }
  return [...starts].sort();
}

/** End of a booking that starts at startTime and lasts durationMinutes. */
export function slotEndTime(startTime: string, durationMinutes = defaultSlotMinutes) {
  const [hours, minutes] = startTime.split(":").map(Number);
  return minutesToTime(Math.min(hours * 60 + minutes + durationMinutes, 23 * 60 + 59));
}

export function timeToMinutes(time: string) {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function durationMinutes(startTime: string, endTime: string) {
  return Math.max(1, timeToMinutes(endTime) - timeToMinutes(startTime));
}

export const slotStatusStyles: Record<string, string> = {
  BOOKED: "border-amber-300 bg-amber-100 text-amber-700",
  CONFIRMED: "border-cyan-300 bg-cyan-100 text-cyan-700",
  ARRIVED: "border-blue-300 bg-blue-100 text-blue-700",
  COMPLETED: "border-emerald-300 bg-emerald-100 text-emerald-700",
  PAID: "border-teal-300 bg-teal-100 text-teal-700",
  CANCELLED: "border-red-300 bg-red-100 text-red-700",
  NO_SHOW: "border-slate-300 bg-slate-100 text-slate-600",
};

/** Key for the slot grid, so status is not conveyed by colour alone. */
export const slotLegend = [
  { label: "Сул", className: "border-slate-300 bg-white" },
  { label: "Сонгосон", className: "border-cyan-700 bg-cyan-700" },
  { label: "Захиалсан", className: slotStatusStyles.BOOKED },
  { label: "Баталгаажсан", className: slotStatusStyles.CONFIRMED },
  { label: "Ирсэн", className: slotStatusStyles.ARRIVED },
  { label: "Цуцалсан (сонгож болно)", className: slotStatusStyles.CANCELLED },
  { label: "Багтахгүй", className: "border-dashed border-slate-300 bg-slate-100" },
];
