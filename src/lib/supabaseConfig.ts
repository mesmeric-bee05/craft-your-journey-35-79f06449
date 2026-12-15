/**
 * Supabase connection settings.
 *
 * The values are resolved once, from the build environment when it provides
 * them, and otherwise from the project's own public defaults. The URL and the
 * publishable key are public by design — they ship inside the browser bundle
 * either way — so holding them here keeps the app working on a host whose
 * environment variables have not been set, instead of failing to start.
 */

const FALLBACK_URL = "https://kvvaaupclqzjelgcsrbe.supabase.co";
const FALLBACK_PUBLISHABLE_KEY = "sb_publishable_pp-xftmu7z3qCDeDUMOFBw_SLCwGS6H";
const FALLBACK_PROJECT_ID = "kvvaaupclqzjelgcsrbe";

function read(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

export const SUPABASE_URL = read(import.meta.env.VITE_SUPABASE_URL) ?? FALLBACK_URL;
export const SUPABASE_PUBLISHABLE_KEY =
  read(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY) ?? FALLBACK_PUBLISHABLE_KEY;
export const SUPABASE_PROJECT_ID =
  read(import.meta.env.VITE_SUPABASE_PROJECT_ID) ?? FALLBACK_PROJECT_ID;

/** Always true now that the defaults are known; kept for callers that guard on it. */
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_PUBLISHABLE_KEY);
