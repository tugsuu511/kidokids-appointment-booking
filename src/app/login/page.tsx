import Image from "next/image";

import { LoginForm } from "@/components/auth/login-form";

// Set by the login API when a native (pre-hydration) form post fails.
const loginErrors: Record<string, string> = {
  invalid: "Хэрэглэгчийн нэр эсвэл нууц үг буруу байна.",
  locked: "Олон удаа буруу оруулсан тул түр түгжигдлээ. Хэсэг хүлээгээд дахин оролдоно уу.",
  server: "Нэвтрэх үед алдаа гарлаа. Хэсэг хүлээгээд дахин оролдоно уу.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { error } = await searchParams;
  const initialError = typeof error === "string" ? (loginErrors[error] ?? "") : "";

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-100 p-6">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-8 text-center">
          <Image
            src="/uploads/Logo.png"
            alt="Kido Kids"
            width={280}
            height={100}
            className="mx-auto h-20 w-full object-contain"
            priority
          />
          <h1 className="mt-3 text-3xl font-bold text-slate-900">Нэвтрэх</h1>
        </div>
        <LoginForm initialError={initialError} />
      </div>
    </main>
  );
}
