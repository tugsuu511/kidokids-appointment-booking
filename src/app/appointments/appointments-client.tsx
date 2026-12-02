"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";

import { DailyAppointments } from "@/components/appointments/daily-appointments";
import { appointmentChangedEventName, type AppointmentChangeEvent } from "@/components/appointments/appointment-realtime-listener";
import { PatientPicker, patientDisplayName, type PatientPickerMode, type PickedPatient } from "@/components/appointments/patient-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatAppointmentDate, statusLabels, type Appointment, type AppointmentStatusValue } from "@/lib/appointments";
import { describeWorkingHours, isWithinWorkingHours, unrestrictedHours, type WorkingHours } from "@/lib/schedule";
import { defaultSlotMinutes, slotEndTime, slotLegend, slotStatusStyles, slotsForHours, timeToMinutes } from "@/lib/slots";

type Option = { id: string; label: string };
type ServiceOption = Option & { durationMin?: number };
type SlotAppointment = { startTime: string; endTime: string; status: AppointmentStatusValue };
type Availability = { key: string; slots: SlotAppointment[]; workingHours: WorkingHours; error: string };

const selectClass = "mt-2 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500";
const requiredMark = <span aria-hidden="true" className="text-red-600">*</span>;

/** Pre-select only when there is nothing to choose between. */
const onlyOption = (options: Option[]) => (options.length === 1 ? options[0].id : "");

export function AppointmentsClient({ initialDate, initialAppointments, doctors, services, initialPatient = null }: { initialDate: string; initialAppointments: Appointment[]; doctors: Option[]; services: ServiceOption[]; initialPatient?: PickedPatient | null }) {
  const [appointments, setAppointments] = useState(initialAppointments);
  const [isOpen, setIsOpen] = useState(Boolean(initialPatient));
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [availabilityVersion, setAvailabilityVersion] = useState(0);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [date, setDate] = useState(initialDate);
  const [listDate, setListDate] = useState(initialDate);
  const [listRefreshVersion, setListRefreshVersion] = useState(0);
  const [patient, setPatient] = useState<PickedPatient | null>(initialPatient);
  const [patientMode, setPatientMode] = useState<PatientPickerMode>("search");
  const [doctorId, setDoctorId] = useState(onlyOption(doctors));
  const [startTime, setStartTime] = useState("");
  const [serviceId, setServiceId] = useState(onlyOption(services));
  const service = services.find((item) => item.id === serviceId);
  const duration = service?.durationMin ?? defaultSlotMinutes;
  const availabilityKey = `${doctorId}:${date}:${availabilityVersion}`;
  const currentAvailability = availability?.key === availabilityKey ? availability : null;
  const availabilityError = currentAvailability?.error ?? "";
  const isAvailabilityReady = Boolean(doctorId && date && currentAvailability && !availabilityError);
  const isAvailabilityLoading = Boolean(doctorId && date && !currentAvailability);
  const knownSlotAppointments = appointments.filter((appointment) =>
    appointment.doctor.id === doctorId &&
    appointment.appointmentDate.slice(0, 10) === date
  );
  const slotAppointments = isAvailabilityReady ? currentAvailability!.slots : knownSlotAppointments;
  const workingHours = currentAvailability?.workingHours ?? unrestrictedHours;
  const slots = slotsForHours(workingHours);

  useEffect(() => {
    if (!isOpen || !doctorId || !date) return;

    const controller = new AbortController();

    void fetch(`/api/appointments?doctorId=${encodeURIComponent(doctorId)}&date=${encodeURIComponent(date)}`, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Цагийн мэдээлэл авахад алдаа гарлаа.");
        if (!controller.signal.aborted) {
          setAvailability({ key: availabilityKey, slots: data.appointments, workingHours: data.workingHours ?? unrestrictedHours, error: "" });
        }
      })
      .catch((requestError: unknown) => {
        if (controller.signal.aborted) return;
        setAvailability({ key: availabilityKey, slots: [], workingHours: unrestrictedHours, error: requestError instanceof Error ? requestError.message : "Цагийн мэдээлэл авахад алдаа гарлаа." });
      });

    return () => controller.abort();
  }, [availabilityKey, date, doctorId, isOpen]);

  useEffect(() => {
    const onAppointmentChanged = (event: Event) => {
      const change = (event as CustomEvent<AppointmentChangeEvent>).detail;
      if (change?.action === "resync" || (change?.appointmentDate === date && change.doctorId === doctorId)) {
        setAvailabilityVersion((version) => version + 1);
      }
    };
    window.addEventListener(appointmentChangedEventName, onAppointmentChanged);
    return () => window.removeEventListener(appointmentChangedEventName, onAppointmentChanged);
  }, [date, doctorId]);

  const getTimeAppointment = (time: string) => {
    const slotStart = timeToMinutes(time);
    const slotEnd = timeToMinutes(slotEndTime(time, duration));
    const overlapping = slotAppointments.filter((appointment) => timeToMinutes(appointment.startTime) < slotEnd && timeToMinutes(appointment.endTime) > slotStart);
    // An active booking takes precedence over cancelled bookings at the same time.
    return overlapping.find((appointment) => !["CANCELLED", "NO_SHOW"].includes(appointment.status)) ?? overlapping[0];
  };
  const isTimeBooked = (time: string) => {
    const appointment = getTimeAppointment(time);
    return Boolean(appointment && !["CANCELLED", "NO_SHOW"].includes(appointment.status));
  };

  const isOutsideHours = (time: string) => !isWithinWorkingHours(workingHours, time, slotEndTime(time, duration));
  const isTimeUnavailable = (time: string) => isTimeBooked(time) || isOutsideHours(time);

  // The chosen time is never swapped for another one. If it stops being free
  // (someone else booked it), the receptionist is told and must pick again.
  const selectionLost = Boolean(startTime && isAvailabilityReady && isTimeUnavailable(startTime));
  const selectedStartTime = startTime && !selectionLost ? startTime : "";
  const anyFree = slots.some((time) => !isTimeUnavailable(time));
  const hasPatient = Boolean(patient) || patientMode === "new";
  const canSubmit = !isSubmitting && hasPatient && Boolean(doctorId && serviceId && date) && isAvailabilityReady && Boolean(selectedStartTime);

  function resetForm() {
    setPatient(null);
    setPatientMode("search");
    setDoctorId(onlyOption(doctors));
    setServiceId(onlyOption(services));
    setStartTime("");
  }

  async function createAppointment(form: HTMLFormElement) {
    if (!canSubmit) return;
    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }
    const formData = new FormData(form);

    setIsSubmitting(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch("/api/appointments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.fromEntries(formData.entries())) });
      const data = await response.json();
      if (!response.ok) {
        if (response.status === 409) setAvailabilityVersion((version) => version + 1);
        setError(data.error ?? "Захиалга хадгалагдсангүй. Мэдээллээ шалгаад дахин оролдоно уу.");
        return;
      }
      const bookedDate = String(formData.get("appointmentDate"));
      setDate(bookedDate);
      setListDate(bookedDate);
      // Refresh our own save even when the realtime connection is unavailable.
      setListRefreshVersion((version) => version + 1);
      setSuccess(`Захиалга амжилттай үүслээ. ${formatAppointmentDate(bookedDate)} · ${formData.get("startTime")}`);
      setIsOpen(false);
      resetForm();
      setAvailabilityVersion((version) => version + 1);
    } catch {
      setError("Захиалга хадгалагдсангүй. Интернэт холболтоо шалгаад дахин оролдоно уу.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const doctorLabel = doctors.find((item) => item.id === doctorId)?.label;
  const summary = [
    patient ? patientDisplayName(patient) : patientMode === "new" ? "Шинэ хүүхэд" : null,
    doctorLabel,
    service?.label,
    date ? formatAppointmentDate(date) : null,
    selectedStartTime ? `${selectedStartTime}–${slotEndTime(selectedStartTime, duration)}` : null,
  ].filter(Boolean);
  const missing = [
    !hasPatient && "хүүхэд",
    !doctorId && "эмч",
    !serviceId && "үйлчилгээ",
    !selectedStartTime && "цаг",
  ].filter(Boolean);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end"><h1 className="text-3xl font-bold text-slate-900">Цаг захиалга</h1><Button onClick={() => { setAvailabilityVersion((version) => version + 1); setIsOpen((value) => !value); setError(""); setSuccess(""); }}><Plus className="h-4 w-4" /> Шинэ захиалга</Button></div>
      {isOpen ? <form noValidate className="space-y-5 rounded-xl border border-cyan-100 bg-cyan-50/60 p-5" onSubmit={(event) => { event.preventDefault(); void createAppointment(event.currentTarget); }}>
        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">1. Хүүхэд</h2>
          <PatientPicker selected={patient} onSelect={setPatient} mode={patientMode} onModeChange={setPatientMode} />
          {patient ? <>
            <input type="hidden" name="patientId" value={patient.id} />
            <input type="hidden" name="patientFirstName" value={patient.firstName} />
            <input type="hidden" name="patientLastName" value={patient.lastName} />
          </> : null}
        </div>

        <div className="space-y-2">
          <h2 className="text-sm font-semibold text-slate-900">2. Эмч, үйлчилгээ, огноо</h2>
          <div className="grid gap-4 md:grid-cols-3">
            <label className="text-sm font-medium text-slate-700">Эмч {requiredMark}<select name="doctorId" value={doctorId} onChange={(event) => { setDoctorId(event.target.value); setStartTime(""); }} required className={selectClass}><option value="" disabled>Эмч сонгох</option>{doctors.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            <label className="text-sm font-medium text-slate-700">Үйлчилгээ {requiredMark}<select name="serviceId" value={serviceId} onChange={(event) => { setServiceId(event.target.value); setStartTime(""); }} required className={selectClass}><option value="" disabled>Үйлчилгээ сонгох</option>{services.map((item) => <option key={item.id} value={item.id}>{item.label}{item.durationMin ? ` · ${item.durationMin} мин` : ""}</option>)}</select></label>
            <label className="text-sm font-medium text-slate-700">Огноо {requiredMark}<Input name="appointmentDate" type="date" value={date} onChange={(event) => { setDate(event.target.value); setStartTime(""); }} required className="mt-2" /></label>
          </div>
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-slate-900">3. Цаг {isAvailabilityLoading ? <span className="ml-2 text-xs font-normal text-slate-500">Шалгаж байна...</span> : isAvailabilityReady && workingHours.configured ? <span className="ml-2 text-xs font-normal text-slate-600">Ажлын цаг: {describeWorkingHours(workingHours)}</span> : null}</legend>
          <input type="hidden" name="startTime" value={selectedStartTime} />
          <input type="hidden" name="endTime" value={selectedStartTime ? slotEndTime(selectedStartTime, duration) : ""} />
          {!doctorId ? <p className="text-sm text-slate-600">Сул цагийг харахын тулд эхлээд эмч сонгоно уу.</p> : <>
            {selectionLost ? <p role="alert" className="text-sm font-medium text-amber-800">Сонгосон {startTime} цаг одоо боломжгүй боллоо (өөр захиалга орсон). Өөр цаг сонгоно уу.</p> : null}
            {isAvailabilityReady && !anyFree ? <p className="text-sm text-amber-800">{workingHours.configured && workingHours.windows.length === 0 ? "Эмч энэ өдөр ажиллахгүй. Өөр өдөр эсвэл өөр эмч сонгоно уу." : "Энэ өдөр сул цаг алга. Өөр өдөр сонгоно уу."}</p> : null}
            {availabilityError ? <div role="alert" className="flex items-center gap-2 text-sm text-red-600"><p>{availabilityError} Цагийг дахин шалгана уу.</p><Button type="button" variant="outline" size="sm" onClick={() => setAvailabilityVersion((version) => version + 1)}>Дахин шалгах</Button></div> : null}
            <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8 xl:grid-cols-10">
              {slots.map((time) => {
                const appointment = getTimeAppointment(time);
                const booked = isTimeBooked(time);
                const outside = !booked && isOutsideHours(time);
                return (
                  <span key={time} tabIndex={booked ? 0 : undefined} aria-label={booked ? `${time} захиалагдсан, сонгох боломжгүй` : undefined} className={`group relative block ${booked ? "cursor-not-allowed" : ""}`}>
                    <button
                      type="button"
                      disabled={booked || outside || !isAvailabilityReady || isSubmitting}
                      onClick={() => setStartTime(time)}
                      className={`h-10 w-full rounded-md border px-2 text-sm font-medium transition-colors ${outside ? "cursor-not-allowed border-dashed border-slate-300 bg-slate-100 text-slate-500 line-through" : appointment ? slotStatusStyles[appointment.status] ?? "border-slate-300 bg-slate-100 text-slate-600" : !isAvailabilityReady ? "border-slate-300 bg-slate-100 text-slate-500" : selectedStartTime === time ? "border-cyan-700 bg-cyan-700 text-white" : "border-slate-300 bg-white text-slate-700 hover:border-cyan-400 hover:bg-cyan-50"} ${booked ? "pointer-events-none" : !isAvailabilityReady ? "cursor-not-allowed" : appointment && selectedStartTime === time ? "ring-2 ring-cyan-700" : ""}`}
                      aria-label={booked ? `${time} захиалагдсан` : outside ? `${time} үйлчилгээ ажлын цагт багтахгүй` : `${time} сонгох`}
                      aria-describedby={booked ? `unavailable-${time}` : undefined}
                      aria-pressed={!booked && selectedStartTime === time}
                      title={outside ? "Үйлчилгээ ажлын цагт багтахгүй" : appointment ? statusLabels[appointment.status] : undefined}
                    >
                      {time}
                    </button>
                    {booked ? <span id={`unavailable-${time}`} role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 w-max max-w-48 -translate-x-1/2 rounded bg-white px-2 py-1 text-xs font-medium text-red-600 opacity-0 shadow-sm ring-1 ring-red-200 transition-opacity group-hover:opacity-100 group-focus:opacity-100">Энэ цаг захиалагдсан. Сонгох боломжгүй.</span> : null}
                  </span>
                );
              })}
            </div>
            <ul aria-label="Цагийн тайлбар" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
              {slotLegend.map((item) => <li key={item.label} className="flex items-center gap-1.5"><span aria-hidden="true" className={`inline-block h-3 w-3 rounded-sm border ${item.className}`} />{item.label}</li>)}
            </ul>
          </>}
        </fieldset>

        <label className="block text-sm font-medium text-slate-700">Шинж тэмдэг, зовиур<Input name="notes" placeholder="Хүүхдийн шинж тэмдэг, зовиурыг бичнэ үү" className="mt-2" /></label>

        <div className="flex flex-col gap-3 border-t border-cyan-100 pt-4 lg:flex-row lg:items-center lg:justify-between">
          <p aria-live="polite" className="text-sm text-slate-700">
            {missing.length === 0
              ? <><span className="font-medium text-slate-900">Баталгаажуулах:</span> {summary.join(" · ")}</>
              : <>Дутуу: {missing.join(", ")}</>}
          </p>
          <div className="flex gap-2"><Button type="submit" disabled={!canSubmit}>{isSubmitting ? "Хадгалж байна..." : "Хадгалах"}</Button><Button type="button" variant="outline" onClick={() => setIsOpen(false)}>Болих</Button></div>
        </div>
      </form> : null}
      {error ? <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {success ? <p role="status" className="rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</p> : null}
      <DailyAppointments initialDate={initialDate} initialAppointments={initialAppointments} selectedDate={listDate} refreshVersion={listRefreshVersion} editable doctors={doctors} onDateChange={(value) => { setDate(value); setListDate(value); }} onStatusChange={(id, status) => {
        setAppointments((items) => items.map((item) => item.id === id ? { ...item, status } : item));
        setAvailabilityVersion((version) => version + 1);
      }} onRescheduled={() => setAvailabilityVersion((version) => version + 1)} />
    </div>
  );
}
