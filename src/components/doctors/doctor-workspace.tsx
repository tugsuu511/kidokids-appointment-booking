"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, CreditCard, FileText, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { appointmentChangedEventName, type AppointmentChangeEvent } from "@/components/appointments/appointment-realtime-listener";
import { PatientProfileForm } from "@/components/doctors/doctor-patient-tools";
import { FollowUpSlotPicker } from "@/components/doctors/follow-up-slot-picker";
import { durationMinutes } from "@/lib/slots";
import { PatientDetailsDialog } from "@/components/patients/patient-details-dialog";
import { PatientSearchPanel } from "@/components/patients/patient-search-panel";
import { CancelAppointmentDialog } from "@/components/appointments/appointment-dialogs";
import { formatAge } from "@/lib/patients";
import {
  dateFromValue,
  formatAppointmentDate,
  manuallySelectableAppointmentStatusOptions,
  shiftDate,
  statusLabels,
  statusStyles,
  todayValue,
  type Appointment,
  type AppointmentStatusValue,
} from "@/lib/appointments";

function money(value: string | undefined) {
  return new Intl.NumberFormat("mn-MN", { maximumFractionDigits: 0 }).format(Number(value ?? 0));
}

// Unsaved visit notes are kept per appointment for the browser session, so
// switching to another child, another day or reloading never discards them.
const draftPrefix = "visit-note-draft:";

function readDrafts() {
  const drafts: Record<string, string> = {};
  try {
    for (let index = 0; index < window.sessionStorage.length; index += 1) {
      const key = window.sessionStorage.key(index);
      if (key?.startsWith(draftPrefix)) drafts[key.slice(draftPrefix.length)] = window.sessionStorage.getItem(key) ?? "";
    }
  } catch {
    // Storage can be unavailable (privacy mode); drafts then live in memory only.
  }
  return drafts;
}

function storeDraft(appointmentId: string, value: string | null) {
  try {
    if (value === null) window.sessionStorage.removeItem(draftPrefix + appointmentId);
    else window.sessionStorage.setItem(draftPrefix + appointmentId, value);
  } catch {
    // See readDrafts.
  }
}

export function DoctorWorkspace({
  initialDate,
  initialAppointments,
  doctorName,
}: {
  initialDate: string;
  initialAppointments: Appointment[];
  doctorName: string;
}) {
  const [date, setDate] = useState(initialDate);
  const [appointments, setAppointments] = useState(initialAppointments);
  const [selectedId, setSelectedId] = useState(initialAppointments[0]?.id ?? "");
  const [followUpAppointmentId, setFollowUpAppointmentId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [cancelling, setCancelling] = useState<Appointment | null>(null);
  const selected = appointments.find((appointment) => appointment.id === selectedId) ?? appointments[0];
  const savedNote = (appointment: Appointment) => appointment.visitRecord?.note ?? "";
  const hasDraft = (appointment: Appointment) => drafts[appointment.id] !== undefined && drafts[appointment.id] !== savedNote(appointment);
  const noteValue = selected ? (drafts[selected.id] ?? savedNote(selected)) : "";

  // sessionStorage only exists in the browser, so drafts are read after mount.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDrafts(readDrafts()), []);

  function updateDraft(appointmentId: string, value: string | null) {
    storeDraft(appointmentId, value);
    setDrafts((current) => {
      const next = { ...current };
      if (value === null) delete next[appointmentId];
      else next[appointmentId] = value;
      return next;
    });
  }
  const scheduleFollowUp = Boolean(selected && followUpAppointmentId === selected.id);
  const canComplete = selected?.status === "ARRIVED";
  const selectableStatuses = selected ? manuallySelectableAppointmentStatusOptions(selected.status) : [];

  const load = useCallback(async (value = date, preferredId = selectedId) => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/appointments?date=${encodeURIComponent(value)}`, { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Цагийн жагсаалт авахад алдаа гарлаа.");
      setAppointments(data.appointments);
      setSelectedId(
        data.appointments.some((appointment: Appointment) => appointment.id === preferredId)
          ? preferredId
          : (data.appointments[0]?.id ?? ""),
      );
    } catch (caught) {
      setAppointments([]);
      setSelectedId("");
      setError(caught instanceof Error ? caught.message : "Цагийн жагсаалт авахад алдаа гарлаа.");
    } finally {
      setLoading(false);
    }
  }, [date, selectedId]);

  useEffect(() => {
    const onAppointmentChanged = (event: Event) => {
      const change = (event as CustomEvent<AppointmentChangeEvent>).detail;
      if (change?.action === "resync" || change?.appointmentDate === date) void load(date, selectedId);
    };
    window.addEventListener(appointmentChangedEventName, onAppointmentChanged);
    return () => window.removeEventListener(appointmentChangedEventName, onAppointmentChanged);
  }, [date, load, selectedId]);

  async function request(url: string, body: object, method = "POST", successMessage = "Амжилттай хадгаллаа.") {
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const response = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Үйлдлийг хадгалах үед алдаа гарлаа.");
      await load();
      setSuccess(successMessage);
      return true;
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Үйлдлийг хадгалах үед алдаа гарлаа.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function changeDate(value: string) {
    if (!dateFromValue(value) || value === date) return;
    setDate(value);
    setSuccess("");
    setFollowUpAppointmentId(null);
    void load(value, "");
  }

  async function saveAppointment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;

    const form = new FormData(event.currentTarget);
    if (scheduleFollowUp && !form.get("startTime")) {
      setSuccess("");
      setError("Давтан үзлэгийн сул цагийг сонгоно уу.");
      return;
    }
    const saved = await request(
      "/api/doctor/appointments",
      {
        action: "complete",
        appointmentId: selected.id,
        note: form.get("note"),
        amount: form.get("amount"),
        description: form.get("description"),
        scheduleFollowUp,
        ...(scheduleFollowUp
          ? {
              appointmentDate: form.get("appointmentDate"),
              startTime: form.get("startTime"),
              endTime: form.get("endTime"),
            }
          : {}),
      },
      "POST",
      scheduleFollowUp
        ? "Үзлэг дууслаа. Тэмдэглэл, төлөх дүн, давтан үзлэгийн цаг хадгалагдлаа."
        : "Үзлэг дууслаа. Тэмдэглэл болон төлөх дүн хадгалагдлаа.",
    );

    if (saved) {
      setFollowUpAppointmentId(null);
      updateDraft(selected.id, null);
    }
  }

  async function cancelAppointment(appointment: Appointment, reason: string) {
    try {
      const response = await fetch("/api/appointments", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: appointment.id, status: "CANCELLED", cancellationReason: reason }),
      });
      const data = await response.json();
      if (!response.ok) return data.error ?? "Цуцлах үед алдаа гарлаа. Дахин оролдоно уу.";
      setCancelling(null);
      await load();
      setSuccess("Захиалга цуцлагдлаа.");
      return null;
    } catch {
      return "Цуцлах үед алдаа гарлаа. Интернэт холболтоо шалгаад дахин оролдоно уу.";
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Миний үзлэгүүд</h1>
          <p className="mt-1 text-sm text-slate-500">{doctorName} · зөвхөн таны нэр дээрх цагууд</p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="icon" aria-label="Өмнөх өдөр" onClick={() => changeDate(shiftDate(date, -1))}>
            <ChevronLeft className="h-4 w-4" />
          </Button>
          <Input aria-label="Огноо" type="date" value={date} onChange={(event) => changeDate(event.target.value)} className="w-40" />
          <Button type="button" variant="outline" size="icon" aria-label="Дараагийн өдөр" onClick={() => changeDate(shiftDate(date, 1))}>
            <ChevronRight className="h-4 w-4" />
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => changeDate(todayValue())}>Өнөөдөр</Button>
        </div>
      </div>

      {error ? <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {success ? <p role="status" className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</p> : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(380px,0.9fr)]">
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 p-4">
            <div>
              <h2 className="font-semibold">Цагийн жагсаалт</h2>
              <p className="text-sm text-slate-500">{formatAppointmentDate(date)} · {appointments.length} цаг</p>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              Шинэчлэх
            </Button>
          </div>
          <div className="divide-y divide-slate-100">
            {appointments.map((appointment) => (
              <button
                key={appointment.id}
                type="button"
                onClick={() => {
                  setSelectedId(appointment.id);
                  setSuccess("");
                  setFollowUpAppointmentId(null);
                }}
                className={`w-full p-4 text-left transition hover:bg-slate-50 ${selected?.id === appointment.id ? "bg-cyan-50/70" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-slate-900">{appointment.startTime} – {appointment.endTime} · {appointment.patient.lastName} {appointment.patient.firstName}</p>
                    <p className="mt-1 text-sm text-slate-600">{[formatAge(appointment.patient.birthDate), appointment.service.name].filter(Boolean).join(" · ")}</p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusStyles[appointment.status] ?? "bg-slate-100"}`}>
                      {statusLabels[appointment.status]}
                    </span>
                    {hasDraft(appointment) ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Хадгалаагүй тэмдэглэл</span> : null}
                  </div>
                </div>
              </button>
            ))}
            {!loading && appointments.length === 0 ? <p className="p-10 text-center text-sm text-slate-500">Энэ өдөр таны цаг байхгүй.</p> : null}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          {selected ? (
            <div key={selected.id} className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900">{selected.patient.lastName} {selected.patient.firstName}</h2>
                  <p className="text-sm text-slate-600">
                    {[
                      formatAge(selected.patient.birthDate) ?? "Төрсөн огноо бүртгээгүй",
                      selected.patient.gender ? { MALE: "Эрэгтэй", FEMALE: "Эмэгтэй", OTHER: "Бусад" }[selected.patient.gender] : null,
                      `${selected.startTime} – ${selected.endTime}`,
                      selected.service.name,
                    ].filter(Boolean).join(" · ")}
                  </p>
                  <p className="text-sm text-slate-600">Эцэг эхийн утас: {selected.patient.phone && selected.patient.phone !== "-" ? selected.patient.phone : "—"}</p>
                </div>
                <PatientDetailsDialog key={selected.patient.id} patientId={selected.patient.id} />
              </div>

              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
                <p className="text-xs font-medium uppercase tracking-wide text-amber-800">Захиалгын үеийн зовиур</p>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-900">{selected.notes?.trim() || "Бүртгээгүй"}</p>
                {selected.patient.notes?.trim() ? <p className="mt-2 text-sm text-slate-700"><span className="font-medium">Үйлчлүүлэгчийн тэмдэглэл:</span> {selected.patient.notes}</p> : null}
              </div>

              <label className="block text-sm font-medium text-slate-700">
                Үзлэгийн төлөв
                <select
                  value={selected.status}
                  disabled={saving || selectableStatuses.length === 1}
                  onChange={(event) => {
                    const status = event.target.value as AppointmentStatusValue;
                    // Cancelling always asks for a reason, same dialog as reception uses.
                    if (status === "CANCELLED") {
                      setCancelling(selected);
                      return;
                    }
                    void request("/api/appointments", { id: selected.id, status }, "PATCH", "Үзлэгийн төлөв шинэчлэгдлээ.");
                  }}
                  className="mt-2 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {selectableStatuses.map((value) => <option key={value} value={value}>{statusLabels[value]}</option>)}
                </select>
              </label>

              {!canComplete ? <p className="rounded-lg bg-slate-50 px-4 py-3 text-sm text-slate-600">
                {selected.status === "COMPLETED" || selected.status === "PAID"
                  ? "Энэ үзлэг дууссан тул төлөвийн урсгалыг буцаах боломжгүй."
                  : "Үзлэгийн мэдээллийг хадгалж дуусгахын өмнө төлөвийг “Ирсэн” болгоно."}
              </p> : null}

              <form onSubmit={saveAppointment} className="space-y-5 border-t border-slate-100 pt-5">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 font-medium text-slate-800">
                    <FileText className="h-4 w-4 text-cyan-700" />
                    Үзлэгийн тэмдэглэл
                  </div>
                  <textarea
                    name="note"
                    aria-label="Үзлэгийн тэмдэглэл"
                    aria-describedby="visit-note-hint"
                    value={noteValue}
                    onChange={(event) => updateDraft(selected.id, event.target.value)}
                    required
                    maxLength={4000}
                    rows={6}
                    className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
                    placeholder="Онош, үзлэгийн дүгнэлт, зөвлөмж..."
                  />
                  <p id="visit-note-hint" className="text-xs text-slate-500">
                    {hasDraft(selected)
                      ? "Ноорог энэ компьютер дээр түр хадгалагдсан. Өөр хүүхэд сонгосон ч устахгүй; «Үзлэгийг дуусгах» дарахад бүртгэгдэнэ."
                      : "Бичсэн тэмдэглэл үзлэг бүрт тусдаа ноорог болж хадгалагдана."}
                  </p>
                </div>

                <div className="space-y-3 border-t border-slate-100 pt-5">
                  <label className="flex cursor-pointer items-center gap-3 font-medium text-slate-800">
                    <input
                      type="checkbox"
                      checked={scheduleFollowUp}
                      onChange={(event) => setFollowUpAppointmentId(event.target.checked ? selected.id : null)}
                      className="h-4 w-4 rounded border-slate-300 text-cyan-700 focus:ring-cyan-600"
                    />
                    Давтан үзлэг товлох
                  </label>
                  {scheduleFollowUp ? <FollowUpSlotPicker key={selected.id} initialDate={date < todayValue() ? todayValue() : date} durationMinutes={durationMinutes(selected.startTime, selected.endTime)} /> : null}
                </div>

                <div className="grid gap-3 border-t border-slate-100 pt-5">
                  <div className="flex items-center gap-2 font-medium text-slate-800">
                    <CreditCard className="h-4 w-4 text-cyan-700" />
                    Төлөх дүн
                  </div>
                  <Input
                    name="amount"
                    aria-label="Төлбөрийн дүн"
                    type="number"
                    min="1"
                    step="1"
                    defaultValue={selected.paymentOrder?.amount ?? selected.service.price ?? ""}
                    required
                  />
                  <Input
                    name="description"
                    aria-label="Төлбөрийн тайлбар"
                    defaultValue={selected.paymentOrder?.description ?? ""}
                    placeholder="Тайлбар (сонголтоор)"
                  />
                  <p className="text-xs text-slate-500">
                    Дүн: {money(selected.paymentOrder?.amount ?? selected.service.price)} ₮ · {selected.paymentOrder ? "бүртгэлтэй дүнг шинэчилнэ" : "ресепшнд төлөх дүн илгээнэ"}
                  </p>
                </div>

                <Button type="submit" disabled={saving || !canComplete} className="w-full">
                  {saving ? "Хадгалж байна..." : canComplete ? "Үзлэгийг дуусгаж, төлбөр үүсгэх" : "Үзлэг дуусгах боломжгүй"}
                </Button>
              </form>

              <details className="group rounded-lg border border-slate-200">
                <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-50">Үйлчлүүлэгчийн мэдээлэл засах</summary>
                <div className="p-3 pt-0">
                  <PatientProfileForm patient={selected.patient} disabled={saving} onSaved={() => load(date, selected.id)} />
                </div>
              </details>
            </div>
          ) : (
            <p className="py-12 text-center text-sm text-slate-500">Үзэх цаг сонгоно уу.</p>
          )}
        </section>
      </div>

      <PatientSearchPanel />

      <CancelAppointmentDialog
        appointment={cancelling}
        onClose={() => setCancelling(null)}
        onConfirm={(reason) => cancelAppointment(cancelling!, reason)}
      />
    </div>
  );
}
