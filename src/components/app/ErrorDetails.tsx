"use client";

import { useState } from "react";
import { errorDetails, staleApp } from "@/lib/site/errorReport";

const CONTACT_EMAIL = process.env.NEXT_PUBLIC_CONTACT_EMAIL;

/**
 * Under an error page: a way to send us what happened, since the app reports nothing by itself. Copies a short
 * plain-text report (no diagram content) and, when a contact address is set, offers it as an email.
 */
export default function ErrorDetails({ error, digest }: { error: unknown; digest?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [shown, setShown] = useState("");

  // Built on click: the path, time and browser only exist in the browser, and the time should be when it's sent.
  const report = () => errorDetails(error, { digest, path: window.location.pathname, userAgent: navigator.userAgent });

  async function copy() {
    const text = report();
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      setShown(text);
      setState("failed");
    }
  }

  function email() {
    if (!CONTACT_EMAIL) return;
    const body = `What I was doing when it happened:\n\n\n${report()}`;
    window.location.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent("Building Block error")}&body=${encodeURIComponent(body)}`;
  }

  return (
    <div className="flex max-w-md flex-col items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
      {staleApp(error) && (
        <p>Building Block was updated while this page was open. Reloading the page usually fixes this.</p>
      )}
      <p>
        If it keeps happening, send us the error details. They describe the error and your browser, never your diagram.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <button type="button" onClick={copy} className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100">
          Copy error details
        </button>
        {CONTACT_EMAIL && (
          <button type="button" onClick={email} className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100">
            Email them to us
          </button>
        )}
      </div>
      <span role="status">
        {state === "copied" ? "Copied" : state === "failed" ? "Couldn't copy: select the text below and copy it" : ""}
      </span>
      {state === "failed" && shown && (
        <textarea readOnly value={shown} rows={6} className="w-full rounded border border-zinc-300 p-2 font-mono text-xs dark:border-zinc-700" />
      )}
    </div>
  );
}
