"use client";
import { useActionState, useState } from "react";
import { sendMagicLink, signInWithPasscode, type LoginState } from "./actions";

const inputClass = "rounded-md border border-zinc-300 bg-transparent px-3 py-2 dark:border-zinc-700";
const buttonClass = "rounded-md bg-foreground px-3 py-2 font-medium text-background disabled:opacity-60";

type Mode = "email" | "passcode";

export function LoginForm({ passcodeEnabled }: { passcodeEnabled: boolean }) {
  const [mode, setMode] = useState<Mode>("email");
  const showPasscode = passcodeEnabled && mode === "passcode";
  return (
    <div className="flex w-full flex-col gap-4">
      {passcodeEnabled && <ModeSwitch mode={mode} onChange={setMode} />}
      {showPasscode ? <PasscodeForm /> : <EmailForm />}
    </div>
  );
}

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const options: { value: Mode; label: string }[] = [
    { value: "email", label: "Email link" },
    { value: "passcode", label: "Passcode" },
  ];
  return (
    <div role="group" aria-label="Sign-in method" className="grid grid-cols-2 rounded-md border border-zinc-300 p-1 text-sm dark:border-zinc-700">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={mode === o.value}
          onClick={() => onChange(o.value)}
          className={
            mode === o.value
              ? "rounded bg-foreground px-3 py-1.5 font-medium text-background"
              : "rounded px-3 py-1.5 text-zinc-600 dark:text-zinc-400"
          }
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function EmailForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(sendMagicLink, { status: "idle" });
  return (
    <form action={action} className="flex w-full flex-col gap-3">
      <label htmlFor="email" className="text-sm font-medium">Email</label>
      <input id="email" name="email" type="email" required autoComplete="email" className={inputClass} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Sending…" : "Email me a sign-in link"}
      </button>
      <Status state={state} />
    </form>
  );
}

function PasscodeForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(signInWithPasscode, { status: "idle" });
  return (
    <form action={action} className="flex w-full flex-col gap-3">
      <label htmlFor="passcode" className="text-sm font-medium">Passcode</label>
      <input id="passcode" name="passcode" type="password" required autoComplete="current-password" className={inputClass} />
      <button type="submit" disabled={pending} className={buttonClass}>
        {pending ? "Signing in…" : "Sign in"}
      </button>
      <Status state={state} />
    </form>
  );
}

function Status({ state }: { state: LoginState }) {
  if (!state.message) return null;
  return (
    <p role="status" className={state.status === "error" ? "text-sm text-red-600" : "text-sm text-zinc-600 dark:text-zinc-400"}>
      {state.message}
    </p>
  );
}
