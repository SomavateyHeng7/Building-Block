import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { hstsHeader } from "@/lib/site/hsts";
import { proxy } from "@/proxy";

afterEach(() => vi.unstubAllEnvs());

describe("hstsHeader", () => {
  it("is off unless a max-age is set", () => {
    expect(hstsHeader({})).toBeNull();
    expect(hstsHeader({ HSTS_MAX_AGE: "" })).toBeNull();
    expect(hstsHeader({ HSTS_MAX_AGE: "0" })).toBeNull();
  });

  it("ignores values that aren't a whole number of seconds", () => {
    for (const value of ["-1", "1y", "3.5", "300; preload"]) expect(hstsHeader({ HSTS_MAX_AGE: value })).toBeNull();
  });

  it("sends the age given, capped at two years, with subdomains only when asked", () => {
    expect(hstsHeader({ HSTS_MAX_AGE: "300" })).toBe("max-age=300");
    expect(hstsHeader({ HSTS_MAX_AGE: "999999999" })).toBe("max-age=63072000");
    expect(hstsHeader({ HSTS_MAX_AGE: "300", HSTS_INCLUDE_SUBDOMAINS: "on" })).toBe("max-age=300; includeSubDomains");
    expect(hstsHeader({ HSTS_MAX_AGE: "300", HSTS_INCLUDE_SUBDOMAINS: "off" })).toBe("max-age=300");
  });
});

describe("proxy", () => {
  it("adds HSTS to pages over HTTPS once it's configured", () => {
    vi.stubEnv("HSTS_MAX_AGE", "300");
    expect(proxy(new NextRequest("https://example.com/editor")).headers.get("Strict-Transport-Security")).toBe("max-age=300");
  });

  it("never sends it over plain HTTP, or when it isn't configured", () => {
    vi.stubEnv("HSTS_MAX_AGE", "300");
    expect(proxy(new NextRequest("http://localhost/editor")).headers.get("Strict-Transport-Security")).toBeNull();
    vi.unstubAllEnvs();
    expect(proxy(new NextRequest("https://example.com/editor")).headers.get("Strict-Transport-Security")).toBeNull();
  });

  it("covers the maintenance page too", () => {
    vi.stubEnv("HSTS_MAX_AGE", "300");
    vi.stubEnv("MAINTENANCE_MODE", "on");
    const response = proxy(new NextRequest("https://example.com/editor"));
    expect(response.status).toBe(503);
    expect(response.headers.get("Strict-Transport-Security")).toBe("max-age=300");
  });
});
