/** Bookable 30-minute start times shown in booking forms (08:30–17:30). */
export const timeSlots = Array.from({ length: 19 }, (_, index) => {
  const totalMinutes = 8 * 60 + 30 + index * 30;
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
});

export const defaultSlotMinutes = 30;

/** End of a booking that starts at startTime and lasts durationMinutes. */
export function slotEndTime(startTime: string, durationMinutes = defaultSlotMinutes) {
  const [hours, minutes] = startTime.split(":").map(Number);
  const totalMinutes = Math.min(hours * 60 + minutes + durationMinutes, 23 * 60 + 59);
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, "0")}:${String(totalMinutes % 60).padStart(2, "0")}`;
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
