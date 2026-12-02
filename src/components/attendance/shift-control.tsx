"use client";

import { useEffect, useState } from "react";
import { LogIn, LogOut } from "lucide-react";

import { Button } from "@/components/ui/button";

type Shift = { id: string; checkIn: string } | null;

export const shiftChangedEventName = "kidokids:shift-changed";

function clock(value: string) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Ulaanbaatar", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(value));
}

/**
 * «Ажил эхлэх / Ажил дуусгах». Working time is recorded only with these
 * buttons; signing in or out of the system does not affect it.
 */
export function ShiftControl({ variant = "compact" }: { variant?: "compact" | "card" }) {
  const [shift, setShift] = useState<Shift | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const load = () => fetch("/api/attendance/shift", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        setShift(data.open);
        setError("");
      })
      .catch((caught: unknown) => {
        if (controller.signal.aborted) return;
        setError(caught instanceof Error && caught.message ? caught.message : "Ажлын цагийн төлөвийг уншиж чадсангүй.");
      });
    void load();
    const onChanged = () => void load();
    window.addEventListener(shiftChangedEventName, onChanged);
    return () => { controller.abort(); window.removeEventListener(shiftChangedEventName, onChanged); };
  }, []);

  async function update(action: "start" | "finish") {
    if (action === "finish" && !window.confirm("Өнөөдрийн ажлаа дуусгах уу? Дууссан цаг тайланд бүртгэгдэнэ.")) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/attendance/shift", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setShift(data.open);
      window.dispatchEvent(new Event(shiftChangedEventName));
    } catch (caught) {
      setError(caught instanceof Error && caught.message ? caught.message : "Хадгалж чадсангүй. Дахин дарна уу.");
    } finally {
      setSaving(false);
    }
  }

  const loading = shift === undefined && !error;
  const status = loading ? "Ажлын цаг шалгаж байна..." : shift ? `Ажил эхэлсэн ${clock(shift.checkIn)}` : "Ажил эхлээгүй";
  const button = shift
    ? <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => void update("finish")}><LogOut className="h-4 w-4" />{saving ? "Хадгалж байна..." : "Ажил дуусгах"}</Button>
    : <Button type="button" size="sm" disabled={saving || loading} onClick={() => void update("start")}><LogIn className="h-4 w-4" />{saving ? "Хадгалж байна..." : "Ажил эхлэх"}</Button>;

  if (variant === "card") {
    return (
      <section aria-label="Ажлын цаг" className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="font-semibold text-slate-900" aria-live="polite">{status}</p>
          <p className="text-sm text-slate-600">Ажилд ирэхдээ «Ажил эхлэх», явахдаа «Ажил дуусгах» дарна. Системээс гарах нь ажлын цагт нөлөөлөхгүй.</p>
          {error ? <p role="alert" className="mt-1 text-sm text-red-600">{error}</p> : null}
        </div>
        {button}
      </section>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <span aria-live="polite" className={`hidden text-sm lg:inline ${shift ? "text-emerald-700" : "text-slate-600"}`}>{error || status}</span>
      {button}
    </div>
  );
}
