import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseConfigStatus {
  configured: boolean;
  cloudGateDisabled: boolean;
  url: string | null;
  reason: string | null;
}

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseKey =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ||
  '';
// Gate unverified cloud authentication/sync off by default for ordinary faculty release until live multi-account RLS checks pass
const cloudSyncEnabledFlag =
  (import.meta.env.VITE_ENABLE_CLOUD_SYNC as string | undefined)?.trim().toLowerCase() === 'true';

export function getSupabaseConfigStatus(): SupabaseConfigStatus {
  if (!cloudSyncEnabledFlag) {
    return {
      configured: false,
      cloudGateDisabled: true,
      url: null,
      reason:
        'Cloud sync is disabled in v1.0.0 local-first release pending live multi-account security verification.',
    };
  }
  if (!supabaseUrl || !supabaseKey) {
    return {
      configured: false,
      cloudGateDisabled: false,
      url: null,
      reason: 'Supabase environment variables are not configured. Running in local-only mode.',
    };
  }
  try {
    const parsed = new URL(supabaseUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return {
        configured: false,
        cloudGateDisabled: false,
        url: null,
        reason: 'Invalid VITE_SUPABASE_URL protocol.',
      };
    }
    return {
      configured: true,
      cloudGateDisabled: false,
      url: supabaseUrl,
      reason: null,
    };
  } catch {
    return {
      configured: false,
      cloudGateDisabled: false,
      url: null,
      reason: 'VITE_SUPABASE_URL is not a valid URL.',
    };
  }
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (cachedClient) return cachedClient;
  const status = getSupabaseConfigStatus();
  if (!status.configured) return null;

  cachedClient = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });

  return cachedClient;
}
