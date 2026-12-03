import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Nilai NEXT_PUBLIC_* ditanam saat build, jadi harus ditulis literal seperti ini.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

/** False jika pengaturan Supabase belum diisi: aplikasi tetap berjalan penuh secara lokal, tanpa login/cloud. */
export const supabaseConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;
export function getSupabase(): SupabaseClient | null {
  if (!supabaseConfigured) return null;
  return (client ??= createClient(url!, key!, { auth: { flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }));
}
