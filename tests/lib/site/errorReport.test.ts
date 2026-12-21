import { describe, expect, it } from "vitest";
import { errorDetails, staleApp } from "@/lib/site/errorReport";

describe("staleApp", () => {
  it("recognises a file left behind by a newer release, however the browser words it", () => {
    const chunk = new Error("Loading chunk 123 failed.");
    const named = Object.assign(new Error("whatever"), { name: "ChunkLoadError" });
    for (const error of [
      chunk,
      named,
      new TypeError("Failed to fetch dynamically imported module: https://x/_next/static/chunks/a.js"), // Chrome
      new TypeError("error loading dynamically imported module"), // Firefox
      new TypeError("Importing a module script failed."), // Safari
    ]) {
      expect(staleApp(error)).toBe(true);
    }
  });

  it("leaves ordinary errors alone", () => {
    expect(staleApp(new Error("Cannot read properties of undefined"))).toBe(false);
    expect(staleApp("Loading chunk 1 failed")).toBe(false);
    expect(staleApp(null)).toBe(false);
  });
});

describe("errorDetails", () => {
  const now = new Date("2026-12-21T03:00:00Z");

  it("says what failed, where and when, in plain text", () => {
    const error = new TypeError("x is undefined");
    const report = errorDetails(error, { digest: "abc123", path: "/editor", userAgent: "TestBrowser/1", now });
    expect(report).toContain("Error: TypeError: x is undefined");
    expect(report).toContain("Digest: abc123");
    expect(report).toContain("Page: /editor");
    expect(report).toContain("Time: 2026-12-21T03:00:00.000Z");
    expect(report).toContain("Browser: TestBrowser/1");
    expect(report).toContain("Stack:");
  });

  it("names a stale release as the likely cause", () => {
    expect(errorDetails(new Error("Loading chunk 9 failed"), { now })).toContain("updated while this tab was open");
  });

  it("copes with something thrown that isn't an Error, and keeps the stack short", () => {
    expect(errorDetails("boom", { now })).toContain("Error: boom");
    const deep = new Error("deep");
    deep.stack = ["Error: deep", ...Array.from({ length: 20 }, (_, i) => `    at f${i} (file.js:${i})`)].join("\n");
    const frames = errorDetails(deep, { now }).split("\n").filter((line) => line.trimStart().startsWith("at "));
    expect(frames).toHaveLength(5);
  });
});
