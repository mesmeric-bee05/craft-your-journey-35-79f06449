/**
 * Resolves the post-sign-in destination from a `next` query parameter.
 * Only same-origin relative paths are accepted so the parameter can't be used
 * to bounce a signed-in user to another site.
 */
export function safeNextPath(search: string, fallback = "/dashboard"): string {
  const raw = new URLSearchParams(search).get("next");
  if (!raw) return fallback;
  // Reject absolute and protocol-relative targets, a backslash that some
  // browsers read as "//", and control characters that can smuggle a host.
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F]/.test(raw)) return fallback;
  return raw;
}
