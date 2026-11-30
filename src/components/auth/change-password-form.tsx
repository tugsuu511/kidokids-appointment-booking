"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { minPasswordLength, newPasswordProblem } from "@/lib/password-policy";

export function ChangePasswordForm({ username }: { username: string }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  async function submit(formData: FormData) {
    const currentPassword = String(formData.get("currentPassword") ?? "");
    const newPassword = String(formData.get("newPassword") ?? "");
    const confirmPassword = String(formData.get("confirmPassword") ?? "");
    const problem = newPassword !== confirmPassword
      ? "Шинэ нууц үг хоёр удаа ижил байх ёстой."
      : newPasswordProblem(newPassword, { username, currentPassword });
    if (problem) {
      setError(problem);
      return;
    }

    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Нууц үг солих үед алдаа гарлаа.");
      window.location.replace(data.redirectTo ?? "/");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Нууц үг солих үед алдаа гарлаа.");
      setSaving(false);
    }
  }

  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); void submit(new FormData(event.currentTarget)); }}>
      <div className="space-y-2">
        <Label htmlFor="currentPassword">Одоогийн нууц үг</Label>
        <Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required />
      </div>
      <div className="space-y-2">
        <Label htmlFor="newPassword">Шинэ нууц үг</Label>
        <Input id="newPassword" name="newPassword" type="password" autoComplete="new-password" minLength={minPasswordLength} required />
        <p className="text-xs text-slate-500">Дор хаяж {minPasswordLength} тэмдэгт, үсэг болон тоо агуулсан байна.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Шинэ нууц үг давтах</Label>
        <Input id="confirmPassword" name="confirmPassword" type="password" autoComplete="new-password" required />
      </div>
      {error ? <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p> : null}
      <Button type="submit" className="w-full" disabled={saving}>
        {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Нууц үг солих
      </Button>
    </form>
  );
}
