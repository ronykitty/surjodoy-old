import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://emlqdupekpnckvslphws.supabase.co';

export const SUPABASE_PUBLISHABLE_KEY =
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_WxDsoNfGVoUpVUAK0AUnrA_blTic4x0';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: false,
  },
});

export async function checkSupabaseConnectivity(): Promise<{ connected: boolean; detail: string }> {
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/`, {
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
      },
    });
    if (res.ok || res.status === 200 || res.status === 404) {
      return { connected: true, detail: 'Supabase API গেটওয়ে সচল রয়েছে।' };
    }
    return { connected: false, detail: `HTTP ${res.status}` };
  } catch (err) {
    return { connected: false, detail: err instanceof Error ? err.message : 'সংযোগ ব্যর্থ' };
  }
}
