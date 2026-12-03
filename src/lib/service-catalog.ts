import "server-only";

import { prisma } from "@/lib/prisma";

export type CatalogService = { id: string; name: string; durationMin: number; price: string; isActive: boolean; appointmentCount: number };
export type ServiceCatalog = { services: CatalogService[] };

export async function getServiceCatalog(): Promise<ServiceCatalog> {
  const services = await prisma.service.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: { id: true, name: true, durationMin: true, price: true, isActive: true, _count: { select: { appointments: true } } },
  });
  return { services: services.map(({ _count, price, ...service }) => ({ ...service, price: price.toString(), appointmentCount: _count.appointments })) };
}
