"use client";

import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CatalogService, ServiceCatalog } from "@/lib/service-catalog";

type Message = { kind: "error" | "success"; text: string } | null;

function money(value: string) {
  return new Intl.NumberFormat("mn-MN", { maximumFractionDigits: 0 }).format(Number(value));
}

export function ServiceCatalogClient({ initialCatalog }: { initialCatalog: ServiceCatalog }) {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message>(null);

  async function send(method: "POST" | "PATCH", body: object, success: string) {
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/services", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Хадгалах үед алдаа гарлаа.");
      setCatalog(data);
      setMessage({ kind: "success", text: success });
      return true;
    } catch (error) {
      setMessage({ kind: "error", text: error instanceof Error ? error.message : "Хадгалах үед алдаа гарлаа." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function addService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = { name: String(data.get("name") ?? "").trim(), durationMin: Number(data.get("durationMin")), price: Number(data.get("price")) };
    if (await send("POST", body, "Үйлчилгээ нэмэгдлээ.")) form.reset();
  }

  return (
    <div className="space-y-5">
      {message ? <p role={message.kind === "error" ? "alert" : "status"} className={`rounded-md px-4 py-3 text-sm ${message.kind === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p> : null}

      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-label="Үйлчилгээ">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Үйлчилгээ</th><th className="px-4 py-3">Хугацаа (мин)</th><th className="px-4 py-3">Үнэ (₮)</th><th className="px-4 py-3">Төлөв</th><th className="px-4 py-3 text-right">Үйлдэл</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {catalog.services.map((service) => <ServiceRow key={`${service.id}:${service.name}:${service.durationMin}:${service.price}:${service.isActive}`} service={service} busy={busy} send={send} />)}
              {catalog.services.length === 0 ? <tr><td colSpan={5} className="px-4 py-6 text-center text-slate-500">Үйлчилгээ бүртгэлгүй.</td></tr> : null}
            </tbody>
          </table>
        </div>

        <form onSubmit={(event) => void addService(event)} className="flex flex-wrap items-end gap-2 border-t border-slate-100 bg-slate-50/60 p-4">
          <label className="text-xs font-medium text-slate-600">Шинэ үйлчилгээ<Input name="name" required minLength={2} maxLength={100} className="mt-1 w-64 bg-white" /></label>
          <label className="text-xs font-medium text-slate-600">Хугацаа (мин)<Input name="durationMin" type="number" min={5} max={240} step={5} defaultValue={30} required className="mt-1 w-28 bg-white" /></label>
          <label className="text-xs font-medium text-slate-600">Үнэ (₮)<Input name="price" type="number" min={0} step={100} required className="mt-1 w-36 bg-white" /></label>
          <Button type="submit" size="sm" disabled={busy}><Plus className="h-4 w-4" />Нэмэх</Button>
        </form>
      </section>
    </div>
  );
}

function ServiceRow({ service, busy, send }: {
  service: CatalogService;
  busy: boolean;
  send: (method: "POST" | "PATCH", body: object, success: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const formId = `service-${service.id}`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = {
      id: service.id,
      name: String(data.get("name") ?? "").trim(),
      durationMin: Number(data.get("durationMin")),
      price: Number(data.get("price")),
    };
    if (await send("PATCH", body, "Үйлчилгээ шинэчлэгдлээ.")) setEditing(false);
  }

  if (!editing) {
    return (
      <tr className={service.isActive ? "" : "text-slate-400"}>
        <td className="px-4 py-3 font-medium">{service.name}<span className="ml-2 text-xs font-normal text-slate-400">{service.appointmentCount} захиалга</span></td>
        <td className="px-4 py-3">{service.durationMin}</td>
        <td className="px-4 py-3">{money(service.price)}</td>
        <td className="px-4 py-3">{service.isActive ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Идэвхтэй</span> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Идэвхгүй</span>}</td>
        <td className="space-x-2 px-4 py-3 text-right">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>Засах</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void send("PATCH", { id: service.id, isActive: !service.isActive }, service.isActive ? "Үйлчилгээ идэвхгүй боллоо." : "Үйлчилгээ идэвхжлээ.")}>
            {service.isActive ? "Идэвхгүй болгох" : "Идэвхжүүлэх"}
          </Button>
        </td>
      </tr>
    );
  }

  return (
    <tr className="bg-cyan-50/40">
      <td className="px-4 py-2"><form id={formId} onSubmit={(event) => void save(event)} /><Input form={formId} name="name" defaultValue={service.name} required minLength={2} maxLength={100} aria-label="Үйлчилгээний нэр" className="bg-white" /></td>
      <td className="px-4 py-2"><Input form={formId} name="durationMin" type="number" min={5} max={240} step={5} defaultValue={service.durationMin} required aria-label="Хугацаа (мин)" className="w-24 bg-white" /></td>
      <td className="px-4 py-2"><Input form={formId} name="price" type="number" min={0} step={100} defaultValue={Number(service.price)} required aria-label="Үнэ" className="w-32 bg-white" /></td>
      <td className="px-4 py-2 text-xs text-slate-500">{service.isActive ? "Идэвхтэй" : "Идэвхгүй"}</td>
      <td className="space-x-2 px-4 py-2 text-right">
        <Button type="submit" form={formId} size="sm" disabled={busy}>Хадгалах</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>Болих</Button>
      </td>
    </tr>
  );
}
