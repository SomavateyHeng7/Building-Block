import { afterEach, describe, expect, it } from "vitest";
import { reportIfStaleApp } from "@/lib/editor/staleApp";
import { currentToasts, dismissToast } from "@/lib/editor/toast";

afterEach(() => currentToasts().forEach((toast) => dismissToast(toast.id)));

describe("reportIfStaleApp", () => {
  it("explains an update and offers a reload when a release's file is gone", () => {
    expect(reportIfStaleApp(new TypeError("Failed to fetch dynamically imported module: /_next/static/chunks/x.js"))).toBe(true);
    const [toast] = currentToasts();
    expect(toast.kind).toBe("error");
    expect(toast.title).toBe("Building Block has been updated");
    expect(toast.description).toMatch(/Save/);
    expect(toast.action?.label).toBe("Reload");
  });

  it("leaves other errors to the caller", () => {
    expect(reportIfStaleApp(new Error("Couldn't draw the picture"))).toBe(false);
    expect(currentToasts()).toHaveLength(0);
  });
});
