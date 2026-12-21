"use client";

import "./globals.css";
import { useEffect } from "react";
import ErrorDetails from "@/components/app/ErrorDetails";
import { useDiagramStore } from "@/lib/diagram/store";
import { downloadDiagramJson, hasContent } from "@/lib/diagram/persistence/file";

/**
 * The last line of defence: the root layout itself failed, so this replaces the whole page, <html> and <body>
 * included, without the theme, toasts or consent gate. The diagram store lives outside React, so a diagram open in
 * the editor is still in memory and can be downloaded before anything else is tried.
 */
export default function GlobalError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const diagram = useDiagramStore((state) => state.diagram);
  const recoverable = hasContent(diagram);

  useEffect(() => {
    console.error(error);
  }, [error]);

  const primary = "rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700";
  const secondary = "rounded border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-100";

  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-white p-6 text-center font-sans text-zinc-900 antialiased">
        <title>Something went wrong · Building Block</title>
        <h1 className="text-xl font-semibold">Something went wrong</h1>
        <p className="max-w-md text-sm text-zinc-600">
          {recoverable
            ? "Your diagram is still here. Download it as a JSON file first so nothing is lost, then try again."
            : "Diagrams you saved to a file are not affected. Try again, or go back to the start page."}
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          {recoverable && (
            <button type="button" className={primary} onClick={() => downloadDiagramJson(diagram)}>
              Download diagram (JSON)
            </button>
          )}
          <button type="button" className={recoverable ? secondary : primary} onClick={() => retry()}>
            Try again
          </button>
          {/* A full page load, not a client-side link: the app's own navigation is what just failed. */}
          <a href="/diagrams" className={secondary}>
            Start page
          </a>
        </div>
        <ErrorDetails error={error} digest={error.digest} />
      </body>
    </html>
  );
}
