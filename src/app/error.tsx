"use client";

import { useEffect } from "react";
import Link from "next/link";
import ErrorDetails from "@/components/app/ErrorDetails";

export default function AppError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="flex min-h-dvh w-full flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-xl font-semibold">Something went wrong</h1>
      <p className="max-w-sm text-sm text-zinc-600 dark:text-zinc-400">
        Diagrams you saved to a file are not affected. Anything unsaved in this tab may be lost.
      </p>
      <div className="flex gap-3">
        <button
          type="button"
          className="rounded bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          onClick={() => retry()}
        >
          Try again
        </button>
        <Link
          href="/diagrams"
          className="rounded border border-zinc-300 px-4 py-2 text-sm font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-900"
        >
          Start page
        </Link>
      </div>
      <ErrorDetails error={error} digest={error.digest} />
    </div>
  );
}