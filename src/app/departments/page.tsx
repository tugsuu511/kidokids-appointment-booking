import { ServiceCatalogClient } from "@/components/services/service-catalog-client";
import { requireRole } from "@/lib/auth";
import { getServiceCatalog } from "@/lib/service-catalog";

export default async function DepartmentsPage() {
  await requireRole("ADMIN");
  const catalog = await getServiceCatalog();
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold text-slate-900">Тасаг, үйлчилгээ</h1>
        <p className="mt-2 text-slate-600">Үйлчилгээний нэр, үнэ, үргэлжлэх хугацаа. Өөрчлөлт зөвхөн шинэ захиалгад нөлөөлнө.</p>
      </div>
      <ServiceCatalogClient initialCatalog={catalog} />
    </div>
  );
}
