"use client";

import { useEffect, useState } from "react";
import { Search, UserPlus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatAppointmentDate } from "@/lib/appointments";
import { formatAge, type PatientProfile } from "@/lib/patients";

export type PickedPatient = Pick<PatientProfile, "id" | "firstName" | "lastName" | "registerNo" | "phone" | "birthDate">;

export function patientDisplayName(patient: Pick<PatientProfile, "firstName" | "lastName">) {
  return `${patient.lastName} ${patient.firstName}`.trim();
}

function patientFacts(patient: PickedPatient) {
  const age = formatAge(patient.birthDate);
  return [
    patient.birthDate ? `${formatAppointmentDate(patient.birthDate)}${age ? ` (${age})` : ""}` : "Төрсөн огноо —",
    `РД: ${patient.registerNo || "—"}`,
    `Утас: ${patient.phone && patient.phone !== "-" ? patient.phone : "—"}`,
  ].join(" · ");
}

export type PatientPickerMode = "search" | "new";

/**
 * First step of a booking: find the child by register number, name or phone
 * and confirm them by name and birth date, or explicitly register a new child.
 * A selected child is submitted as patientId only, so a booking never edits an
 * existing record behind the receptionist's back.
 */
export function PatientPicker({ selected, onSelect, mode, onModeChange: setMode }: { selected: PickedPatient | null; onSelect: (patient: PickedPatient | null) => void; mode: PatientPickerMode; onModeChange: (mode: PatientPickerMode) => void }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ query: string; patients: PickedPatient[]; error: string } | null>(null);
  const trimmed = query.trim();
  const current = results?.query === trimmed ? results : null;
  const searching = trimmed.length >= 2 && !current;

  useEffect(() => {
    if (selected || mode !== "search" || trimmed.length < 2) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void fetch(`/api/patients?q=${encodeURIComponent(trimmed)}`, { cache: "no-store", signal: controller.signal })
        .then(async (response) => {
          const data = await response.json();
          if (!response.ok) throw new Error(data.error ?? "Хайлт амжилтгүй боллоо.");
          setResults({ query: trimmed, patients: data.patients, error: "" });
        })
        .catch((caught: unknown) => {
          if (controller.signal.aborted) return;
          setResults({ query: trimmed, patients: [], error: `${caught instanceof Error ? caught.message : "Хайлт амжилтгүй боллоо."} Дахин оролдоно уу.` });
        });
    }, 300);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [mode, selected, trimmed]);

  if (selected) {
    return (
      <section aria-label="Сонгосон хүүхэд" className="flex flex-col gap-3 rounded-lg border border-cyan-200 bg-white p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wide text-cyan-700">Хүүхэд</p>
          <p className="font-semibold text-slate-900">{patientDisplayName(selected)}</p>
          <p className="text-sm text-slate-600">{patientFacts(selected)}</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => { onSelect(null); setMode("search"); }}><X className="h-4 w-4" />Өөр хүүхэд сонгох</Button>
      </section>
    );
  }

  if (mode === "new") {
    return (
      <section aria-label="Шинэ хүүхэд бүртгэх" className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="font-semibold text-slate-900">Шинэ хүүхэд бүртгэх</p>
          <Button type="button" variant="ghost" size="sm" onClick={() => setMode("search")}><Search className="h-4 w-4" />Хайлт руу буцах</Button>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-sm font-medium text-slate-700">Овог<Input name="patientLastName" autoComplete="off" placeholder="Жишээ: Батын" className="mt-2" /></label>
          <label className="text-sm font-medium text-slate-700">Нэр <span aria-hidden="true" className="text-red-600">*</span><Input name="patientFirstName" autoComplete="off" placeholder="Жишээ: Эрдэнэ" required aria-required="true" className="mt-2" /></label>
          <label className="text-sm font-medium text-slate-700">Төрсөн огноо<Input name="patientBirthDate" type="date" className="mt-2" /></label>
          <label className="text-sm font-medium text-slate-700">Эцэг эхийн утас <span aria-hidden="true" className="text-red-600">*</span><Input name="patientPhone" type="tel" placeholder="99112233" required aria-required="true" className="mt-2" /></label>
          <label className="text-sm font-medium text-slate-700">Регистрийн дугаар<Input name="patientRegisterNo" placeholder="Жишээ: АА00112233" autoComplete="off" className="mt-2" /></label>
          <label className="text-sm font-medium text-slate-700">Хүйс<select name="patientGender" defaultValue="" className="mt-2 h-10 w-full rounded-md border border-slate-300 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"><option value="">Сонгох</option><option value="MALE">Эрэгтэй</option><option value="FEMALE">Эмэгтэй</option><option value="OTHER">Бусад</option></select></label>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Хүүхэд хайх" className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <label className="block text-sm font-medium text-slate-700">Хүүхэд хайх <span aria-hidden="true" className="text-red-600">*</span>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          // Enter would otherwise submit the whole booking form.
          onKeyDown={(event) => { if (event.key === "Enter") event.preventDefault(); }}
          placeholder="РД, нэр эсвэл утасны дугаар"
          autoComplete="off"
          className="mt-2"
        />
      </label>
      <div aria-live="polite" className="space-y-2">
        {trimmed.length < 2 ? <p className="text-sm text-slate-500">Хамгийн багадаа 2 тэмдэгт бичнэ үү. Шинэ хүүхэд бол хайгаад олдохгүй үед бүртгэнэ.</p> : null}
        {searching ? <p className="text-sm text-slate-500">Хайж байна...</p> : null}
        {current?.error ? <p role="alert" className="text-sm text-red-600">{current.error}</p> : null}
        {current && !current.error && current.patients.length === 0 ? <p className="text-sm text-slate-600">«{trimmed}» гэсэн хүүхэд олдсонгүй.</p> : null}
        {current?.patients.length ? (
          <ul className="max-h-64 space-y-2 overflow-y-auto">
            {current.patients.map((patient) => (
              <li key={patient.id} className="flex flex-col gap-2 rounded-md border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="font-medium text-slate-900">{patientDisplayName(patient)}</p>
                  <p className="text-xs text-slate-600">{patientFacts(patient)}</p>
                </div>
                <Button type="button" size="sm" onClick={() => onSelect(patient)} aria-label={`${patientDisplayName(patient)} сонгох`}>Сонгох</Button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <Button type="button" variant="outline" size="sm" onClick={() => setMode("new")}><UserPlus className="h-4 w-4" />Шинэ хүүхэд бүртгэх</Button>
    </section>
  );
}
