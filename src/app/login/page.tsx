import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { passcodeConfig } from "@/lib/auth/passcode";
import { LoginForm } from "./LoginForm";

export const metadata: Metadata = { title: "Sign in · Record Globe" };

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 px-4">
      <h1 className="text-2xl font-semibold">Record Globe</h1>
      <Suspense fallback={null}>
        <LinkError searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<LoginForm passcodeEnabled={false} />}>
        <LoginOptions />
      </Suspense>
    </main>
  );
}

/** Reads PASSCODE per request (not at build time) so setting, clearing or expiring it takes effect. */
async function LoginOptions() {
  await connection();
  return <LoginForm passcodeEnabled={passcodeConfig() !== null} />;
}

async function LinkError({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const { error } = await searchParams;
  if (!error) return null;
  return <p className="text-sm text-red-600">That sign-in link didn&apos;t work or has expired. Request a new one.</p>;
}
