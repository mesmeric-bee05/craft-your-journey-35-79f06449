/**
 * Public backend connection settings supplied by the build environment.
 *
 * The URL and publishable key are safe for browser use, but they must always
 * come from this project's managed public configuration. Never substitute a
 * different project's fallback: that would split accounts and data by host.
 */
function read(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : undefined;
}

function required(value: unknown, name: string): string {
  const setting = read(value);
  if (!setting) {
    throw new Error(`${name} is missing. Configure this project's public backend settings before deployment.`);
  }
  return setting;
}

export const SUPABASE_URL = required(import.meta.env.VITE_SUPABASE_URL, "VITE_SUPABASE_URL");
export const SUPABASE_PUBLISHABLE_KEY = required(
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
  "VITE_SUPABASE_PUBLISHABLE_KEY",
);
export const SUPABASE_PROJECT_ID = required(
  import.meta.env.VITE_SUPABASE_PROJECT_ID,
  "VITE_SUPABASE_PROJECT_ID",
);

export const isSupabaseConfigured = true;
