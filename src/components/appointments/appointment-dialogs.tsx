"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatAppointmentDate, todayValue, type Appointment, type AppointmentStatusValue } from "@/lib/appointments";
import { describeWorkingHours, isWithinWorkingHours, unrestrictedHours, type WorkingHours } from "@/lib/schedule";
import { durationMinutes, slotEndTime, slotsForHours, timeToMinutes } from "@/lib/slots";

type Option = { id: string; label: string };

function Shell({ open, onOpenChange, title, children }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; children: ReactNode }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-slate-950/50" />
        <Dialog.Content aria-describedby={undefined} className="fixed left-1/2 top-1/2 z-50 max-h-[90vh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl bg-white p-6 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-4 border-b border-slate-200 pb-4">
            <Dialog.Title className="text-xl font-bold text-slate-900">{title}</Dialog.Title>
            <Dialog.Close asChild><Button type="button" variant="ghost" size="icon" aria-label="Хаах"><X className="h-5 w-5" /></Button></Dialog.Close>
          </div>
          <div className="pt-4">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function patientName(appointment: Appointment) {
  return `${appointment.patient.lastName} ${appointment.patient.firstName}`.trim();
}

export function CancelAppointmentDialog({ appointment, onClose, onConfirm }: {
  appointment: Appointment | null;
  onClose: () => void;
  /** Resolves with an error message to show, or null on success. */
  onConfirm: (reason: string) => Promise<string | null>;
}) {
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    const trimmed = reason.trim();
    if (trimmed.length < 2) {
      setError("Цуцалсан шалтгааныг бичнэ үү.");
      return;
    }
    setSaving(true);
    setError("");
    const failure = await onConfirm(trimmed);
    setSaving(false);
    if (failure) setError(failure);
    else setReason("");
  }

  return (
    <Shell open={Boolean(appointment)} onOpenChange={(open) => { if (!open && !saving) { setReason(""); setError(""); onClose(); } }} title="Захиалга цуцлах">
      {appointment ? (
        <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
          <p className="text-sm text-slate-600">{patientName(appointment)} · {formatAppointmentDate(appointment.appointmentDate)} · {appointment.startTime}–{appointment.endTime} · {appointment.doctor.fullName}</p>
          <label className="block text-sm font-medium text-slate-700">Цуцалсан шалтгаан
            <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} rows={3} required autoFocus className="mt-2 w-full rounded-md border border-slate-300 px-3 py-2 text-sm" placeholder="Жишээ: Эцэг эх нь утсаар цуцалсан" />
          </label>
          {error ? <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Болих</Button>
            <Button type="submit" disabled={saving}>{saving ? "Цуцалж байна..." : "Цуцлах"}</Button>
          </div>
        </form>
      ) : null}
    </Shell>
  );
}

type SlotAppointment = { id?: string; startTime: string; endTime: string; status: AppointmentStatusValue };
type Availability = { key: string; slots: SlotAppointment[]; workingHours: WorkingHours; error: string };

export function RescheduleAppointmentDialog({ appointment, doctors, onClose, onDone }: {
  appointment: Appointment | null;
  doctors: Option[];
  onClose: () => void;
  onDone: (date: string) => void;
}) {
  return (
    <Shell open={Boolean(appointment)} onOpenChange={(open) => { if (!open) onClose(); }} title="Цаг шилжүүлэх">
      {appointment ? <RescheduleForm key={appointment.id} appointment={appointment} doctors={doctors} onClose={onClose} onDone={onDone} /> : null}
    </Shell>
  );
}

function RescheduleForm({ appointment, doctors, onClose, onDone }: { appointment: Appointment; doctors: Option[]; onClose: () => void; onDone: (date: string) => void }) {
  // The booking keeps its length when it moves.
  const duration = durationMinutes(appointment.startTime, appointment.endTime);
  const [doctorId, setDoctorId] = useState(appointment.doctor.id);
  const [date, setDate] = useState(appointment.appointmentDate.slice(0, 10));
  const [startTime, setStartTime] = useState("");
  const [version, setVersion] = useState(0);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const key = `${doctorId}:${date}:${version}`;
  const current = availability?.key === key ? availability : null;
  const hours = current?.workingHours ?? unrestrictedHours;
  // The booking being moved does not block its own new time.
  const others = (current?.slots ?? []).filter((slot) => slot.id !== appointment.id && slot.status !== "CANCELLED" && slot.status !== "NO_SHOW");
  const doctorOptions = doctors.some((doctor) => doctor.id === appointment.doctor.id) ? doctors : [{ id: appointment.doctor.id, label: appointment.doctor.fullName }, ...doctors];

  useEffect(() => {
    if (!doctorId || !date) return;
    const controller = new AbortController();
    void fetch(`/api/appointments?doctorId=${encodeURIComponent(doctorId)}&date=${encodeURIComponent(date)}`, { cache: "no-store", signal: controller.signal })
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
  }, [date, doctorId, key]);

  const isBooked = (time: string) => {
    const start = timeToMinutes(time);
    const end = timeToMinutes(slotEndTime(time, duration));
    return others.some((slot) => timeToMinutes(slot.startTime) < end && timeToMinutes(slot.endTime) > start);
  };
  const isCurrent = (time: string) => doctorId === appointment.doctor.id && date === appointment.appointmentDate.slice(0, 10) && time === appointment.startTime;
  const isUnavailable = (time: string) => isBooked(time) || isCurrent(time) || !isWithinWorkingHours(hours, time, slotEndTime(time, duration));
  const ready = Boolean(current && !current.error);
  const selected = ready && startTime && !isUnavailable(startTime) ? startTime : "";

  async function submit() {
    if (!selected) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reschedule", id: appointment.id, doctorId, appointmentDate: date, startTime: selected, endTime: slotEndTime(selected, duration) }),
      });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) setVersion((value) => value + 1);
        throw new Error(data.error ?? "Цаг шилжүүлэх үед алдаа гарлаа.");
      }
      onDone(date);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Цаг шилжүүлэх үед алдаа гарлаа.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      <p className="text-sm text-slate-600">{patientName(appointment)} · одоогийн цаг: {formatAppointmentDate(appointment.appointmentDate)} {appointment.startTime}–{appointment.endTime} · {appointment.doctor.fullName}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700">Эмч
          <select value={doctorId} onChange={(event) => { setDoctorId(event.target.value); setStartTime(""); }} className="mt-2 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm">
            {doctorOptions.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.label}</option>)}
          </select>
        </label>
        <label className="text-sm font-medium text-slate-700">Шинэ огноо
          <Input type="date" min={todayValue()} value={date} onChange={(event) => { setDate(event.target.value); setStartTime(""); }} className="mt-2" />
        </label>
      </div>
      <fieldset>
        <legend className="text-sm font-medium text-slate-700">Шинэ цаг {!current ? <span className="ml-2 text-xs font-normal text-slate-500">Шалгаж байна...</span> : hours.configured ? <span className="ml-2 text-xs font-normal text-slate-500">Ажлын цаг: {describeWorkingHours(hours)}</span> : null}</legend>
        {current?.error ? <p role="alert" className="mt-2 text-sm text-red-600">{current.error}</p> : null}
        <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
          {slotsForHours(hours).map((time) => {
            const unavailable = isUnavailable(time);
            return (
              <button key={time} type="button" disabled={!ready || unavailable || saving} onClick={() => setStartTime(time)} aria-pressed={selected === time}
                aria-label={isCurrent(time) ? `${time} одоогийн цаг` : unavailable ? `${time} боломжгүй` : `${time} сонгох`}
                className={`h-10 rounded-md border px-2 text-sm font-medium ${selected === time ? "border-cyan-700 bg-cyan-700 text-white" : unavailable || !ready ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400" : "border-slate-300 bg-white text-slate-700 hover:border-cyan-400 hover:bg-cyan-50"}`}>
                {time}
              </button>
            );
          })}
        </div>
      </fieldset>
      {error ? <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" disabled={saving} onClick={onClose}>Болих</Button>
        <Button type="submit" disabled={saving || !selected}>{saving ? "Шилжүүлж байна..." : "Шилжүүлэх"}</Button>
      </div>
    </form>
  );
}
