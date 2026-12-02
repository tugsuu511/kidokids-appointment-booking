import "server-only";

import { dateFromValue, nextDay } from "@/lib/appointments";
import type { DashboardSummaryData } from "@/lib/dashboard";
import { prisma } from "@/lib/prisma";

export async function getDashboardSummary(date: string): Promise<DashboardSummaryData> {
  const day = dateFromValue(date);
  if (!day) throw new Error("Invalid dashboard date");

  // Every pending payment is listed so the count on the panel matches its rows;
  // paid ones are shown only as recent history.
  const orderSelect = {
    id: true,
    amount: true,
    description: true,
    status: true,
    updatedAt: true,
    appointment: {
      select: {
        appointmentDate: true,
        status: true,
        patient: { select: { firstName: true, lastName: true, phone: true } },
        doctor: { select: { fullName: true } },
        service: { select: { name: true } },
      },
    },
  } as const;

  const [totals, pendingOrders, recentPaid, pending] = await Promise.all([
    prisma.appointment.groupBy({
      where: { appointmentDate: { gte: day, lt: nextDay(day) } },
      by: ["status"],
      _count: { _all: true },
    }),
    prisma.paymentOrder.findMany({
      relationLoadStrategy: "join",
      where: { status: "PENDING" },
      orderBy: [{ updatedAt: "asc" }, { id: "asc" }],
      take: 500,
      select: orderSelect,
    }),
    prisma.paymentOrder.findMany({
      relationLoadStrategy: "join",
      where: { status: { not: "PENDING" } },
      orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
      take: 10,
      select: orderSelect,
    }),
    prisma.paymentOrder.aggregate({
      where: { status: "PENDING" },
      _count: { _all: true },
      _sum: { amount: true },
    }),
  ]);

  return {
    date,
    todayCount: totals.reduce((count, item) => count + item._count._all, 0),
    byStatus: Object.fromEntries(totals.map((item) => [item.status, item._count._all])),
    pendingCount: pending._count._all,
    pendingAmount: pending._sum.amount?.toString() ?? "0",
    orders: [...pendingOrders, ...recentPaid].map((order) => ({
      ...order,
      amount: order.amount.toString(),
      updatedAt: order.updatedAt.toISOString(),
      appointment: {
        ...order.appointment,
        appointmentDate: order.appointment.appointmentDate.toISOString().slice(0, 10),
      },
    })),
  };
}
