"use client";

import { useState } from "react";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import { Eye, EyeOff, Loader2, LogIn } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const loginSchema = z.object({
  username: z.string().min(3, "Хэрэглэгчийн нэрээ оруулна уу."),
  password: z.string().min(6, "Нууц үг хамгийн багадаа 6 тэмдэгт байна."),
});

export function LoginForm({ initialError = "" }: { initialError?: string }) {
  const [serverError, setServerError] = useState(initialError);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const form = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: "",
      password: "",
    },
  });

  async function onSubmit(values: z.infer<typeof loginSchema>) {
    setIsSubmitting(true);
    setServerError("");

    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error ?? "Нэвтрэх үед алдаа гарлаа. Дахин оролдоно уу.");
      }

      // Start one fresh document request after Set-Cookie has been committed.
      // A push followed immediately by refresh can issue duplicate RSC requests
      // and race against stale pre-login router state in production.
      window.location.replace(data.redirectTo ?? "/dashboard");
    } catch (error) {
      setServerError(error instanceof Error ? error.message : "Нэвтрэх үед алдаа гарлаа. Дахин оролдоно уу.");
    } finally {
      setIsSubmitting(false);
    }
  }

  const usernameError = form.formState.errors.username?.message;
  const passwordError = form.formState.errors.password?.message;

  return (
    // method/action keep the password out of the URL if the button is pressed
    // before hydration; once hydrated, handleSubmit prevents the native post.
    <form method="post" action="/api/auth/login" onSubmit={form.handleSubmit(onSubmit)} className="space-y-5" noValidate>
      <div className="space-y-2">
        <Label htmlFor="username">Хэрэглэгчийн нэр</Label>
        <Input
          id="username"
          autoComplete="username"
          aria-invalid={Boolean(usernameError)}
          aria-describedby={usernameError ? "username-error" : undefined}
          {...form.register("username")}
        />
        {usernameError && (
          <p id="username-error" role="alert" className="text-sm text-red-600">{usernameError}</p>
        )}
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Нууц үг</Label>
        <div className="relative">
          <Input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            className="pr-11"
            aria-invalid={Boolean(passwordError)}
            aria-describedby={passwordError ? "password-error" : undefined}
            {...form.register("password")}
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center rounded-r-md text-slate-500 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-500"
            aria-label={showPassword ? "Нууц үгийг нуух" : "Нууц үгийг харуулах"}
            aria-pressed={showPassword}
          >
            {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        {passwordError && (
          <p id="password-error" role="alert" className="text-sm text-red-600">{passwordError}</p>
        )}
      </div>

      {serverError ? (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{serverError}</p>
      ) : null}

      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <LogIn className="mr-2 h-4 w-4" />}
        Нэвтрэх
      </Button>

      <p className="text-center text-sm text-slate-500">
        Нууц үгээ мартсан бол админ эсвэл менежерт хандаж шинэчлүүлнэ үү.
      </p>
    </form>
  );
}
