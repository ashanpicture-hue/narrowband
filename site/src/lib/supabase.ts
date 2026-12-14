import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.PUBLIC_SUPABASE_URL ?? "";
const supabaseAnonKey = import.meta.env.PUBLIC_SUPABASE_ANON_KEY ?? "";

export const supabase: SupabaseClient | null =
  supabaseUrl && supabaseAnonKey ? createClient(supabaseUrl, supabaseAnonKey) : null;

export interface AuditSubmission {
  client: string;
  other_client: string | null;
  servers: string;
  goals: string[];
  contact_via: "email" | "phone";
  email: string | null;
  phone: string | null;
  website: string | null;
  marketing_opt_in: boolean;
  turnstile_token: string;
}

/**
 * Sanitize and validate audit form values before parameterized insertion.
 * @supabase/supabase-js uses PostgREST parameterized queries (no raw SQL).
 */
export function sanitizeAuditPayload(raw: AuditSubmission): AuditSubmission {
  const cleanStr = (v: string | null | undefined, max = 200): string | null => {
    if (!v) return null;
    const trimmed = v.trim().slice(0, max);
    return trimmed.length > 0 ? trimmed : null;
  };

  return {
    client: String(raw.client ?? "").trim().slice(0, 60),
    other_client: cleanStr(raw.other_client, 60),
    servers: String(raw.servers ?? "").trim().slice(0, 40),
    goals: Array.isArray(raw.goals)
      ? raw.goals.map((g) => String(g).trim().slice(0, 100)).filter(Boolean).slice(0, 10)
      : [],
    contact_via: raw.contact_via === "phone" ? "phone" : "email",
    email: cleanStr(raw.email, 254),
    phone: cleanStr(raw.phone, 40),
    website: cleanStr(raw.website, 200),
    marketing_opt_in: Boolean(raw.marketing_opt_in),
    turnstile_token: String(raw.turnstile_token ?? "").trim().slice(0, 2048),
  };
}
