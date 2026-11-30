"use client";

import { useEffect, useState, type ReactNode } from "react";

let pendingLogin: Promise<void> | undefined;

function signInAutomatically() {
  pendingLogin ??= (async () => {
    const response = await fetch("/api/auth/auto-login", {
      method: "POST",
      cache: "no-store",
      headers: { "X-Portfolio-Auto-Login": "1" },
    });
    if (!response.ok) throw new Error("Automatic sign-in failed");
    const session = await fetch("/api/auth/get-session", { cache: "no-store" });
    if (!session.ok || !(await session.json())?.user) throw new Error("Session was not saved");
  })().finally(() => { pendingLogin = undefined; });
  return pendingLogin;
}

export function AutoLoginGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"pending" | "ready" | "error">("pending");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    signInAutomatically().then(
      () => { if (active) setState("ready"); },
      () => { if (active) setState("error"); },
    );
    return () => { active = false; };
  }, [attempt]);

  if (state === "ready") return children;

  return (
    <main className="grid min-h-screen place-content-center gap-4 bg-slate-950 px-4 text-center text-slate-100">
      {state === "error" ? <>
        <p role="alert">無法登入預設帳號，請稍後再試。</p>
        <button type="button" className="rounded-lg border border-white/20 px-3 py-2" onClick={() => {
          setState("pending");
          setAttempt((value) => value + 1);
        }}>重新連線</button>
      </> : <p role="status">正在開啟家庭資產簿…</p>}
    </main>
  );
}
