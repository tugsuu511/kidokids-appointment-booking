import "server-only";

import { prisma } from "@/lib/prisma";

export type CatalogService = { id: string; name: string; durationMin: number; price: string; isActive: boolean; departmentId: string; appointmentCount: number };
export type CatalogDepartment = { id: string; name: string; isActive: boolean; services: CatalogService[] };
export type ServiceCatalog = { departments: CatalogDepartment[] };

export async function getServiceCatalog(): Promise<ServiceCatalog> {
  const departments = await prisma.department.findMany({
    orderBy: [{ isActive: "desc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      isActive: true,
      services: {
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: { id: true, name: true, durationMin: true, price: true, isActive: true, departmentId: true, _count: { select: { appointments: true } } },
      },
    },
  });
  return {
    departments: departments.map((department) => ({
      ...department,
      services: department.services.map(({ _count, price, ...service }) => ({ ...service, price: price.toString(), appointmentCount: _count.appointments })),
    })),
  };
}
