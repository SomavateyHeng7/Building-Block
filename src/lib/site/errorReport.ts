/**
 * What went wrong, as plain text someone can paste into an email. The app sends nothing anywhere by itself (no error
 * tracking: see docs/14-security.md), so this is how a crash reaches us. It never includes diagram content: only the
 * error, the page's path (no query string, which may hold a preview token), the time and the browser.
 */
export function errorDetails(
  error: unknown,
  context: { digest?: string; path?: string; userAgent?: string; now?: Date } = {},
): string {
  const err = error instanceof Error ? error : null;
  const lines = [
    "Building Block error report",
    `Error: ${err ? `${err.name}: ${err.message}` : String(error)}`,
    context.digest ? `Digest: ${context.digest}` : null,
    staleApp(error) ? "Likely cause: the app was updated while this tab was open" : null,
    context.path ? `Page: ${context.path}` : null,
    `Time: ${(context.now ?? new Date()).toISOString()}`,
    context.userAgent ? `Browser: ${context.userAgent}` : null,
  ];
  // The first few stack frames say where; more is noise in an email.
  const stack = err?.stack?.split("\n").slice(1, 6).map((line) => line.trim()).filter(Boolean);
  if (stack?.length) lines.push("Stack:", ...stack.map((line) => `  ${line}`));
  return lines.filter((line): line is string => line !== null).join("\n");
}

/**
 * Whether `error` is a code file that failed to load because a newer release replaced it: a tab opened before a
 * deploy asks for the old release's file the first time it needs it (export, thorough layout) and the server no
 * longer has it. Each browser words it differently.
 */
export function staleApp(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if (error.name === "ChunkLoadError") return true;
  return /loading (css )?chunk|failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload/i.test(
    error.message,
  );
}
