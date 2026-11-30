"use client";

import { Plus, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { validateScheduleWindows, weekdayDisplayOrder, weekdayLabels, type ScheduleRow } from "@/lib/schedule";

type Option = { id: string; label: string };
type Window = { key: number; startTime: string; endTime: string };
type Week = Record<number, Window[]>;
type Loaded = { doctorId: string; configured: boolean; week: Week; error: string };

let nextKey = 1;
const emptyWeek = (): Week => Object.fromEntries(weekdayDisplayOrder.map((day) => [day, []]));

function weekFromRows(rows: ScheduleRow[]): Week {
  const week = emptyWeek();
  for (const row of rows) {
    if (row.isActive) week[row.dayOfWeek].push({ key: nextKey++, startTime: row.startTime, endTime: row.endTime });
  }
  return week;
}

function defaultWeek(): Week {
  const week = emptyWeek();
  for (const day of [1, 2, 3, 4, 5]) week[day] = [{ key: nextKey++, startTime: "09:00", endTime: "18:00" }];
  return week;
}

export function ScheduleEditor({ doctors }: { doctors: Option[] }) {
  const [doctorId, setDoctorId] = useState(doctors[0]?.id ?? "");
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [week, setWeek] = useState<Week>(emptyWeek);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "success"; text: string } | null>(null);
  const current = loaded?.doctorId === doctorId ? loaded : null;

  useEffect(() => {
    if (!doctorId) return;
    const controller = new AbortController();
    void fetch(`/api/doctor-schedules?doctorId=${encodeURIComponent(doctorId)}`, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error ?? "Хуваарь авахад алдаа гарлаа.");
        const rows = data.schedules as ScheduleRow[];
        const loadedWeek = weekFromRows(rows);
        setLoaded({ doctorId, configured: rows.length > 0, week: loadedWeek, error: "" });
        setWeek(rows.length > 0 ? loadedWeek : defaultWeek());
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ doctorId, configured: false, week: emptyWeek(), error: error instanceof Error ? error.message : "Хуваарь авахад алдаа гарлаа." });
      });
    return () => controller.abort();
  }, [doctorId]);

  function updateWindow(day: number, key: number, field: "startTime" | "endTime", value: string) {
    setWeek((previous) => ({ ...previous, [day]: previous[day].map((window) => window.key === key ? { ...window, [field]: value } : window) }));
  }

  function addWindow(day: number) {
    setWeek((previous) => {
      const last = previous[day].at(-1);
      const window = last ? { startTime: last.endTime, endTime: last.endTime < "18:00" ? "18:00" : last.endTime } : { startTime: "09:00", endTime: "18:00" };
      return { ...previous, [day]: [...previous[day], { key: nextKey++, ...window }] };
    });
  }

  function removeWindow(day: number, key: number) {
    setWeek((previous) => ({ ...previous, [day]: previous[day].filter((window) => window.key !== key) }));
  }

  async function save(clear = false) {
    const windows = clear ? null : weekdayDisplayOrder.flatMap((dayOfWeek) => week[dayOfWeek].map(({ startTime, endTime }) => ({ dayOfWeek, startTime, endTime })));
    const invalid = windows ? validateScheduleWindows(windows) : null;
    if (invalid) {
      setMessage({ kind: "error", text: invalid });
      return;
    }
    if (clear && !window.confirm("Хуваарийг устгавал энэ эмч рүү ямар ч өдөр, цагт захиалга үүсгэх боломжтой болно. Үргэлжлүүлэх үү?")) return;

    setSaving(true);
    setMessage(null);
    try {
      const response = await fetch("/api/doctor-schedules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ doctorId, windows }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Хуваарь хадгалах үед алдаа гарлаа.");
      const rows = data.schedules as ScheduleRow[];
      const savedWeek = weekFromRows(rows);
      setLoaded({ doctorId, configured: rows.length > 0, week: savedWeek, error: "" });
      setWeek(rows.length > 0 ? savedWeek : defaultWeek());
      setMessage({ kind: "success", text: clear ? "Хуваарь устгагдлаа." : "Хуваарь хадгалагдлаа." });
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Хуваарь хадгалах үед алдаа гарлаа." });
    } finally {
      setSaving(false);
    }
  }

  if (doctors.length === 0) {
    return <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600">Идэвхтэй эмч бүртгэлгүй байна.</p>;
  }

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm" aria-label="Эмчийн долоо хоногийн хуваарь">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <label className="text-sm font-medium text-slate-700">Эмч
          <select value={doctorId} onChange={(event) => { setDoctorId(event.target.value); setMessage(null); }} className="mt-2 block h-10 w-full min-w-64 rounded-md border border-slate-300 bg-white px-3 text-sm">
            {doctors.map((doctor) => <option key={doctor.id} value={doctor.id}>{doctor.label}</option>)}
          </select>
        </label>
        {current && !current.error ? (
          <p className={`rounded-md px-3 py-2 text-sm ${current.configured ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-800"}`}>
            {current.configured ? "Хуваарь идэвхтэй: захиалга зөвхөн ажлын цагт үүснэ." : "Хуваарь тохируулаагүй: одоогоор ямар ч цагт захиалж болно. Доорх загварыг шалгаад хадгална уу."}
          </p>
        ) : null}
      </div>

      {current?.error ? <p role="alert" className="rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{current.error}</p> : null}
      {!current ? <p className="py-8 text-center text-sm text-slate-500">Уншиж байна...</p> : !current.error ? (
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {weekdayDisplayOrder.map((day) => (
            <div key={day} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-start">
              <div className="w-24 pt-2 font-medium text-slate-900">{weekdayLabels[day]}</div>
              <div className="flex-1 space-y-2">
                {week[day].length === 0 ? <p className="pt-2 text-sm text-slate-500">Ажиллахгүй</p> : null}
                {week[day].map((window) => (
                  <div key={window.key} className="flex flex-wrap items-center gap-2">
                    <Input type="time" step={1800} value={window.startTime} onChange={(event) => updateWindow(day, window.key, "startTime", event.target.value)} aria-label={`${weekdayLabels[day]} эхлэх цаг`} className="w-32" />
                    <span className="text-slate-400">–</span>
                    <Input type="time" step={1800} value={window.endTime} onChange={(event) => updateWindow(day, window.key, "endTime", event.target.value)} aria-label={`${weekdayLabels[day]} дуусах цаг`} className="w-32" />
                    <Button type="button" variant="ghost" size="icon" onClick={() => removeWindow(day, window.key)} aria-label={`${weekdayLabels[day]} ${window.startTime}–${window.endTime} интервал устгах`}><Trash2 className="h-4 w-4" /></Button>
                  </div>
                ))}
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => addWindow(day)}><Plus className="h-4 w-4" />Интервал нэмэх</Button>
            </div>
          ))}
        </div>
      ) : null}

      {message ? <p role={message.kind === "error" ? "alert" : "status"} className={`rounded-md px-4 py-3 text-sm ${message.kind === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={saving || !current || Boolean(current.error)} onClick={() => void save()}>{saving ? "Хадгалж байна..." : "Хуваарь хадгалах"}</Button>
        {current?.configured ? <Button type="button" variant="outline" disabled={saving} onClick={() => void save(true)}>Хуваарь устгах</Button> : null}
      </div>
    </section>
  );
}
