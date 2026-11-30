import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";

import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { getSignedInAccount } from "@/lib/auth";
import { roleHomePath } from "@/lib/permissions";

export default async function ChangePasswordPage() {
  const account = await getSignedInAccount();
  if (!account) redirect("/login");

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6 text-center">
          <Image src="/uploads/Logo.png" alt="Kido Kids" width={280} height={100} className="mx-auto h-16 w-full object-contain" priority />
          <h1 className="mt-3 text-2xl font-bold text-slate-900">Нууц үг солих</h1>
          <p className="mt-2 text-sm text-slate-600">
            {account.mustChangePassword
              ? "Таны нууц үг түр эсвэл нийтэд ил болсон байна. Үргэлжлүүлэхийн өмнө шинэ нууц үг үүсгэнэ үү."
              : `${account.user.fullName} · ${account.user.username}`}
          </p>
        </div>
        <ChangePasswordForm username={account.user.username} />
        <div className="mt-6 flex justify-between text-sm">
          {account.mustChangePassword ? <span /> : <Link href={roleHomePath(account.user.role)} className="text-cyan-700 hover:underline">Буцах</Link>}
          <form action="/api/auth/logout" method="post"><button type="submit" className="text-slate-600 hover:underline">Гарах</button></form>
        </div>
      </div>
    </main>
  );
}
