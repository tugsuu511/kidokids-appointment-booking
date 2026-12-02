"use client";

import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { todayValue, type AppointmentStatusValue } from "@/lib/appointments";
import { describeWorkingHours, isWithinWorkingHours, unrestrictedHours, type WorkingHours } from "@/lib/schedule";
import { defaultSlotMinutes, slotEndTime, slotsForHours, timeToMinutes } from "@/lib/slots";

type Slot = { startTime: string; endTime: string; status: AppointmentStatusValue };
type Availability = { key: string; slots: Slot[]; workingHours: WorkingHours; error: string };

/**
 * Picks a free slot in the signed-in doctor's own day. Renders the
 * appointmentDate/startTime/endTime fields the surrounding form submits.
 */
export function FollowUpSlotPicker({ initialDate, durationMinutes = defaultSlotMinutes }: { initialDate: string; durationMinutes?: number }) {
  const [date, setDate] = useState(initialDate);
  const [startTime, setStartTime] = useState("");
  const [version, setVersion] = useState(0);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const key = `${date}:${version}`;
  const current = availability?.key === key ? availability : null;
  const hours = current?.workingHours ?? unrestrictedHours;
  const active = (current?.slots ?? []).filter((slot) => slot.status !== "CANCELLED" && slot.status !== "NO_SHOW");
  const ready = Boolean(current && !current.error);

  useEffect(() => {
    if (!date) return;
    const controller = new AbortController();
    void fetch(`/api/appointments?date=${encodeURIComponent(date)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Цагийн мэдээлэл авахад алдаа гарлаа.");
        setAvailability({ key, slots: data.appointments, workingHours: data.workingHours ?? unrestrictedHours, error: "" });
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setAvailability({ key, slots: [], workingHours: unrestrictedHours, error: caught instanceof Error ? caught.message : "Цагийн мэдээлэл авахад алдаа гарлаа." });
      });
    return () => controller.abort();
  }, [date, key]);

  const isBooked = (time: string) => {
    const start = timeToMinutes(time);
    const end = timeToMinutes(slotEndTime(time, durationMinutes));
    return active.some((slot) => timeToMinutes(slot.startTime) < end && timeToMinutes(slot.endTime) > start);
  };
  const isPast = (time: string) => date === todayValue() && time <= currentTime();
  const isUnavailable = (time: string) => isBooked(time) || isPast(time) || !isWithinWorkingHours(hours, time, slotEndTime(time, durationMinutes));
  const selected = ready && startTime && !isUnavailable(startTime) ? startTime : "";
  const anyFree = ready && slotsForHours(hours).some((time) => !isUnavailable(time));

  return (
    <div className="space-y-3 rounded-lg bg-slate-50 p-4">
      <Input name="appointmentDate" aria-label="Давтан үзлэгийн огноо" type="date" min={todayValue()} value={date} onChange={(event) => { setDate(event.target.value); setStartTime(""); }} required className="max-w-48 bg-white" />
      <input type="hidden" name="startTime" value={selected} />
      <input type="hidden" name="endTime" value={selected ? slotEndTime(selected, durationMinutes) : ""} />
      <p className="text-xs text-slate-500" aria-live="polite">
        {!current ? "Сул цаг шалгаж байна..." : current.error ? "" : !hours.configured ? "Хуваарь тохируулаагүй" : hours.windows.length > 0 ? `Ажлын цаг: ${describeWorkingHours(hours)}` : ""}
      </p>
      {current?.error ? (
        <div role="alert" className="flex items-center gap-2 text-sm text-red-600">
          <p>{current.error}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => setVersion((value) => value + 1)}>Дахин шалгах</Button>
        </div>
      ) : null}
      {ready && !anyFree ? <p className="text-sm text-amber-700">{hours.configured && hours.windows.length === 0 ? "Энэ өдөр ажиллахгүй. Өөр өдөр сонгоно уу." : "Энэ өдөр сул цаг алга."}</p> : null}
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-6" role="group" aria-label="Давтан үзлэгийн цаг">
        {slotsForHours(hours).map((time) => {
          const unavailable = isUnavailable(time);
          return (
            <button key={time} type="button" disabled={!ready || unavailable} onClick={() => setStartTime(time)} aria-pressed={selected === time}
              aria-label={unavailable ? `${time} боломжгүй` : `${time} сонгох`}
              className={`h-9 rounded-md border px-2 text-sm font-medium ${selected === time ? "border-cyan-700 bg-cyan-700 text-white" : unavailable || !ready ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400" : "border-slate-300 bg-white text-slate-700 hover:border-cyan-400 hover:bg-cyan-50"}`}>
              {time}
            </button>
          );
        })}
      </div>
      {ready && anyFree && !selected ? <p className="text-xs text-slate-500">Давтан үзлэгийн цагаа сонгоно уу.</p> : null}
    </div>
  );
}

function currentTime() {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ulaanbaatar", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
}
