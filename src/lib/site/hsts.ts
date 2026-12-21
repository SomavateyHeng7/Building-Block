/**
 * The Strict-Transport-Security header, or null to send none. Off unless `HSTS_MAX_AGE` is set, because a wrong
 * HSTS header is hard to undo: browsers remember it for max-age seconds. Read per request by the proxy, so the
 * age can be raised step by step at the host (300 → 86400 → 31536000) without a rebuild. `HSTS_INCLUDE_SUBDOMAINS`
 * also covers every other subdomain of the site's domain; turn it on only when all of them serve HTTPS.
 * `preload` is never added here: submitting to the preload list is a separate, deliberate step.
 */
export function hstsHeader(env: Record<string, string | undefined> = process.env): string | null {
  const raw = env.HSTS_MAX_AGE?.trim();
  if (!raw || !/^\d+$/.test(raw)) return null;
  const maxAge = Math.min(Number(raw), 63072000); // two years: the most browsers honour
  if (maxAge <= 0) return null;
  const subdomains = /^(on|true|1|yes)$/i.test(env.HSTS_INCLUDE_SUBDOMAINS?.trim() ?? "");
  return `max-age=${maxAge}${subdomains ? "; includeSubDomains" : ""}`;
}
