"use client";

import { Check, LoaderCircle, Search } from "lucide-react";
import { useState } from "react";

import { appointmentChangedEventName, type AppointmentChangeEvent } from "@/components/appointments/appointment-realtime-listener";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatAppointmentDate } from "@/lib/appointments";
import type { PaymentOrderItem } from "@/lib/dashboard";

const paymentStatusLabels: Record<PaymentOrderItem["status"], string> = { PENDING: "Төлөөгүй", PAID: "Төлсөн", CANCELLED: "Цуцалсан" };
const paymentStatusStyles: Record<PaymentOrderItem["status"], string> = {
  PENDING: "bg-amber-100 text-amber-800",
  PAID: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-slate-100 text-slate-600",
};
type View = "pending" | "paid";

function money(value: string) {
  return new Intl.NumberFormat("mn-MN", { maximumFractionDigits: 0 }).format(Number(value));
}

export function PaymentOrdersPanel({ initialOrders, initialPendingCount }: { initialOrders: PaymentOrderItem[]; initialPendingCount: number }) {
  const [paidIds, setPaidIds] = useState<Set<string>>(() => new Set());
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [view, setView] = useState<View>("pending");
  const [query, setQuery] = useState("");
  const allOrders = initialOrders.map((order) => paidIds.has(order.id)
    ? { ...order, status: "PAID" as const, appointment: { ...order.appointment, status: "PAID" as const } }
    : order);
  const optimisticPaidCount = initialOrders.filter((order) => order.status === "PENDING" && paidIds.has(order.id)).length;
  const pendingCount = Math.max(0, initialPendingCount - optimisticPaidCount);
  const search = query.trim().toLowerCase();
  const orders = allOrders
    // Rows paid in this session stay in the pending view until the next refresh, so the receptionist sees the result.
    .filter((order) => view === "pending" ? order.status === "PENDING" || paidIds.has(order.id) : order.status !== "PENDING" && !paidIds.has(order.id))
    .filter((order) => !search || [order.appointment.patient.lastName, order.appointment.patient.firstName, order.appointment.patient.phone, order.appointment.doctor.fullName]
      .some((value) => value.toLowerCase().includes(search)));

  async function markPaid(order: PaymentOrderItem) {
    const patientName = `${order.appointment.patient.lastName} ${order.appointment.patient.firstName}`.trim();
    if (!window.confirm(`${patientName}: ${money(order.amount)} ₮ төлбөр авсныг бүртгэх үү?`)) return;

    setUpdatingId(order.id);
    setError("");
    setSuccess("");

    try {
      const response = await fetch("/api/payment-orders", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: order.id, status: "PAID" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Төлбөрийн төлөв шинэчлэх үед алдаа гарлаа.");

      setPaidIds((current) => new Set(current).add(order.id));
      setSuccess(`${patientName}: ${money(order.amount)} ₮ төлбөр бүртгэгдлээ.`);
      // Update this browser even if the SSE stream lives on another instance.
      window.dispatchEvent(new CustomEvent<AppointmentChangeEvent>(appointmentChangedEventName, {
        detail: {
          appointmentId: data.paymentOrder.appointmentId,
          appointmentDate: data.paymentOrder.appointmentDate,
          doctorId: data.paymentOrder.doctorId,
          action: "payment-updated",
        },
      }));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Төлбөрийн төлөв шинэчлэх үед алдаа гарлаа.");
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" aria-labelledby="payment-orders-heading">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 p-5">
        <div>
          <h2 id="payment-orders-heading" className="font-semibold text-slate-900">Төлбөр</h2>
          <p className="mt-1 text-sm text-slate-600">Үзлэг дуусахад эмчийн илгээсэн төлөх дүн энд орно.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Төлбөрийн шүүлт" className="flex rounded-md border border-slate-300 p-0.5">
            {([["pending", `Төлөөгүй (${pendingCount})`], ["paid", "Сүүлд төлсөн"]] as const).map(([value, label]) => (
              <button key={value} type="button" aria-pressed={view === value} onClick={() => setView(value)}
                className={`rounded px-3 py-1.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500 ${view === value ? "bg-cyan-700 text-white" : "text-slate-700 hover:bg-slate-100"}`}>
                {label}
              </button>
            ))}
          </div>
          <label className="relative">
            <span className="sr-only">Төлбөр хайх</span>
            <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Нэр, утас, эмч" className="h-9 w-48 pl-8" />
          </label>
        </div>
      </div>

      {error ? <p role="alert" className="mx-5 mt-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p> : null}
      {success ? <p role="status" className="mx-5 mt-4 rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">{success}</p> : null}

      {orders.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-sm">
            <thead className="bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-5 py-3">Үйлчлүүлэгч</th>
                <th className="px-5 py-3">Эмч / үйлчилгээ</th>
                <th className="px-5 py-3">Үзлэгийн огноо</th>
                <th className="px-5 py-3 text-right">Төлбөр</th>
                <th className="px-5 py-3">Төлбөрийн төлөв</th>
                <th className="px-5 py-3 text-right">Үйлдэл</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((order) => (
                <tr key={order.id} className={order.status === "PENDING" ? "bg-amber-50/30" : undefined}>
                  <td className="px-5 py-4">
                    <p className="font-medium text-slate-900">{order.appointment.patient.lastName} {order.appointment.patient.firstName}</p>
                    <p className="mt-1 text-xs text-slate-500">{order.appointment.patient.phone}</p>
                  </td>
                  <td className="px-5 py-4">
                    <p className="text-slate-900">{order.appointment.doctor.fullName}</p>
                    <p className="mt-1 text-xs text-slate-500">{order.appointment.service.name}</p>
                    {order.description ? <p className="mt-1 text-xs text-slate-500">{order.description}</p> : null}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-slate-600">
                    {formatAppointmentDate(order.appointment.appointmentDate)}
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-right font-semibold text-slate-900">{money(order.amount)} ₮</td>
                  <td className="whitespace-nowrap px-5 py-4">
                    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium ${paymentStatusStyles[order.status]}`}>
                      {paymentStatusLabels[order.status]}
                    </span>
                  </td>
                  <td className="whitespace-nowrap px-5 py-4 text-right">
                    {order.status === "PENDING" ? (
                      <Button type="button" size="sm" onClick={() => void markPaid(order)} disabled={updatingId !== null}>
                        {updatingId === order.id ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                        {updatingId === order.id ? "Хадгалж байна..." : "Төлбөр авсан"}
                      </Button>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="p-8 text-center text-sm text-slate-500">{search ? `«${query.trim()}» гэсэн төлбөр олдсонгүй.` : view === "pending" ? "Төлөгдөөгүй төлбөр алга." : "Сүүлд төлсөн төлбөр алга."}</p>
      )}
    </section>
  );
}
