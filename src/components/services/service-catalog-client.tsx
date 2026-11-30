"use client";

import { Plus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CatalogDepartment, CatalogService, ServiceCatalog } from "@/lib/service-catalog";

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

  async function createDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get("name") ?? "").trim();
    if (await send("POST", { kind: "department", name }, "Тасаг нэмэгдлээ.")) form.reset();
  }

  return (
    <div className="space-y-5">
      <form onSubmit={(event) => void createDepartment(event)} className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <label className="text-sm font-medium text-slate-700">Шинэ тасаг<Input name="name" required minLength={2} maxLength={100} placeholder="Жишээ: Мэдрэлийн тасаг" className="mt-2 w-72" /></label>
        <Button type="submit" disabled={busy}><Plus className="h-4 w-4" />Тасаг нэмэх</Button>
      </form>

      {message ? <p role={message.kind === "error" ? "alert" : "status"} className={`rounded-md px-4 py-3 text-sm ${message.kind === "error" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>{message.text}</p> : null}

      {catalog.departments.length === 0 ? <p className="rounded-xl border border-slate-200 bg-white p-6 text-slate-600">Тасаг бүртгэлгүй байна.</p> : null}
      {catalog.departments.map((department) => (
        <DepartmentCard key={department.id} department={department} departments={catalog.departments} busy={busy} send={send} />
      ))}
    </div>
  );
}

function DepartmentCard({ department, departments, busy, send }: {
  department: CatalogDepartment;
  departments: CatalogDepartment[];
  busy: boolean;
  send: (method: "POST" | "PATCH", body: object, success: string) => Promise<boolean>;
}) {
  const [renaming, setRenaming] = useState(false);

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (await send("PATCH", { kind: "department", id: department.id, name }, "Тасгийн нэр шинэчлэгдлээ.")) setRenaming(false);
  }

  async function addService(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const body = { kind: "service", departmentId: department.id, name: String(data.get("name") ?? "").trim(), durationMin: Number(data.get("durationMin")), price: Number(data.get("price")) };
    if (await send("POST", body, "Үйлчилгээ нэмэгдлээ.")) form.reset();
  }

  return (
    <section className={`overflow-hidden rounded-xl border bg-white shadow-sm ${department.isActive ? "border-slate-200" : "border-dashed border-slate-300 opacity-80"}`} aria-label={department.name}>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
        {renaming ? (
          <form onSubmit={(event) => void rename(event)} className="flex items-center gap-2">
            <Input name="name" defaultValue={department.name} required minLength={2} maxLength={100} aria-label="Тасгийн нэр" className="w-64" autoFocus />
            <Button type="submit" size="sm" disabled={busy}>Хадгалах</Button>
            <Button type="button" size="sm" variant="outline" onClick={() => setRenaming(false)}>Болих</Button>
          </form>
        ) : (
          <h2 className="text-lg font-semibold text-slate-900">{department.name}{department.isActive ? null : <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Идэвхгүй</span>}</h2>
        )}
        <div className="flex gap-2">
          {!renaming ? <Button type="button" size="sm" variant="outline" onClick={() => setRenaming(true)}>Нэр засах</Button> : null}
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void send("PATCH", { kind: "department", id: department.id, isActive: !department.isActive }, department.isActive ? "Тасаг идэвхгүй боллоо." : "Тасаг идэвхжлээ.")}>
            {department.isActive ? "Идэвхгүй болгох" : "Идэвхжүүлэх"}
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">Үйлчилгээ</th><th className="px-4 py-3">Хугацаа (мин)</th><th className="px-4 py-3">Үнэ (₮)</th><th className="px-4 py-3">Тасаг</th><th className="px-4 py-3">Төлөв</th><th className="px-4 py-3 text-right">Үйлдэл</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {department.services.map((service) => <ServiceRow key={`${service.id}:${service.name}:${service.durationMin}:${service.price}:${service.departmentId}:${service.isActive}`} service={service} departments={departments} busy={busy} send={send} />)}
            {department.services.length === 0 ? <tr><td colSpan={6} className="px-4 py-6 text-center text-slate-500">Үйлчилгээ бүртгэлгүй.</td></tr> : null}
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
  );
}

function ServiceRow({ service, departments, busy, send }: {
  service: CatalogService;
  departments: CatalogDepartment[];
  busy: boolean;
  send: (method: "POST" | "PATCH", body: object, success: string) => Promise<boolean>;
}) {
  const [editing, setEditing] = useState(false);
  const formId = `service-${service.id}`;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const body = {
      kind: "service",
      id: service.id,
      name: String(data.get("name") ?? "").trim(),
      durationMin: Number(data.get("durationMin")),
      price: Number(data.get("price")),
      departmentId: String(data.get("departmentId")),
    };
    if (await send("PATCH", body, "Үйлчилгээ шинэчлэгдлээ.")) setEditing(false);
  }

  if (!editing) {
    return (
      <tr className={service.isActive ? "" : "text-slate-400"}>
        <td className="px-4 py-3 font-medium">{service.name}<span className="ml-2 text-xs font-normal text-slate-400">{service.appointmentCount} захиалга</span></td>
        <td className="px-4 py-3">{service.durationMin}</td>
        <td className="px-4 py-3">{money(service.price)}</td>
        <td className="px-4 py-3">{departments.find((department) => department.id === service.departmentId)?.name}</td>
        <td className="px-4 py-3">{service.isActive ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700">Идэвхтэй</span> : <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">Идэвхгүй</span>}</td>
        <td className="space-x-2 px-4 py-3 text-right">
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>Засах</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => void send("PATCH", { kind: "service", id: service.id, isActive: !service.isActive }, service.isActive ? "Үйлчилгээ идэвхгүй боллоо." : "Үйлчилгээ идэвхжлээ.")}>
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
      <td className="px-4 py-2"><select form={formId} name="departmentId" defaultValue={service.departmentId} aria-label="Тасаг" className="h-10 rounded-md border border-slate-300 bg-white px-2 text-sm">{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></td>
      <td className="px-4 py-2 text-xs text-slate-500">{service.isActive ? "Идэвхтэй" : "Идэвхгүй"}</td>
      <td className="space-x-2 px-4 py-2 text-right">
        <Button type="submit" form={formId} size="sm" disabled={busy}>Хадгалах</Button>
        <Button type="button" size="sm" variant="outline" onClick={() => setEditing(false)}>Болих</Button>
      </td>
    </tr>
  );
}
