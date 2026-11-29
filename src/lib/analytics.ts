import { supabase } from './supabase';
import type { AppLang } from './i18n';
import type { SaasTheme } from '../components/saas/SaasNavbar';

export type AnalyticsEventType =
  | 'page_view'
  | 'template_select'
  | 'export_start'
  | 'export_complete'
  | 'demo_audio_load'
  | 'ai_transcribe'
  | 'google_login_click';

export interface AdminAnalyticsPayload {
  days_back: number;
  generated_at: string;
  overview: {
    views_today: number;
    visitors_today: number;
    views_period: number;
    visitors_period: number;
    exports_completed: number;
    exports_started: number;
    template_clicks: number;
    demo_audio_loads: number;
    total_users: number;
    new_users_period: number;
    total_cloud_projects: number;
    max_cloud_projects_per_user?: number;
  };
  storage?: {
    bucket: string;
    quota_mb: number;
    total_bytes: number;
    total_files: number;
    audio_bytes: number;
    audio_files: number;
    media_bytes: number;
    media_files: number;
    db_size_bytes: number;
    top_users: { email: string; files: number; bytes: number }[];
  };
  ai_transcribe?: {
    daily_limit: number;
    used_today: number;
    used_period: number;
    unique_users_period: number;
    total_audio_bytes_period: number;
    top_users_today: { email: string; used_today: number }[];
  };
  daily_series: { day: string; views: number; visitors: number; exports: number }[];
  top_pages: { path: string; views: number; visitors: number }[];
  top_templates: { name: string; template_id: string; uses: number }[];
  devices: { device_type: string; visitors: number }[];
  languages: { lang: string; visitors: number }[];
  referrers: { source: string; visitors: number }[];
  exports_by_format: { format: string; resolution: string; total: number }[];
  recent_events: {
    id: number;
    created_at: string;
    event_type: string;
    path: string;
    device_type: string;
    referrer: string | null;
    lang: string;
    meta: Record<string, unknown>;
  }[];
}

const SESSION_KEY = 'kinetic_anon_session_v1';
let lastPageKey = '';
let lastPageAt = 0;

function getOrCreateSessionId(): string {
  if (typeof window === 'undefined') return 'server-session';
  try {
    const existing = window.sessionStorage.getItem(SESSION_KEY);
    if (existing && existing.length >= 8) return existing;
    const fresh =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `s_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    window.sessionStorage.setItem(SESSION_KEY, fresh);
    return fresh;
  } catch {
    return `s_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function detectDeviceType(): 'mobile' | 'tablet' | 'desktop' {
  if (typeof window === 'undefined') return 'desktop';
  const w = window.innerWidth;
  if (w < 640) return 'mobile';
  if (w < 1040) return 'tablet';
  return 'desktop';
}

function readExternalReferrer(): string | null {
  if (typeof document === 'undefined' || !document.referrer) return null;
  try {
    const refUrl = new URL(document.referrer);
    if (typeof window !== 'undefined' && refUrl.hostname === window.location.hostname) {
      return null;
    }
    return refUrl.hostname.slice(0, 120);
  } catch {
    return null;
  }
}

export function trackEvent(
  eventType: AnalyticsEventType,
  path: string,
  options?: {
    lang?: AppLang;
    theme?: SaasTheme;
    meta?: Record<string, string | number | boolean>;
  }
): void {
  if (!supabase || typeof window === 'undefined') return;
  // Never track the private admin console itself
  if (path.startsWith('/admin')) return;

  // Deduplicate rapid double-fires in React StrictMode
  if (eventType === 'page_view') {
    const now = Date.now();
    if (path === lastPageKey && now - lastPageAt < 1800) return;
    lastPageKey = path;
    lastPageAt = now;
  }

  const payload = {
    event_type: eventType,
    path: path.slice(0, 120),
    session_id: getOrCreateSessionId(),
    device_type: detectDeviceType(),
    referrer: readExternalReferrer(),
    lang: options?.lang ?? 'id',
    theme: options?.theme ?? 'dark',
    meta: options?.meta ?? {},
  };

  void supabase
    .from('analytics_events')
    .insert(payload)
    .then(() => {});
}

export async function checkIsCurrentUserAdmin(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.rpc('is_current_user_admin');
    if (error) return false;
    return Boolean(data);
  } catch {
    return false;
  }
}

export async function fetchAdminAnalytics(daysBack = 30): Promise<AdminAnalyticsPayload> {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }
  const { data, error } = await supabase.rpc('get_admin_analytics', { days_back: daysBack });
  if (error) {
    throw new Error(error.message);
  }
  return data as AdminAnalyticsPayload;
}

export async function updateAdminSetting(
  key: 'ai_transcribe_daily_limit' | 'storage_quota_mb' | 'max_cloud_projects_per_user',
  value: number
): Promise<{ key: string; value: number }> {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi.');
  }
  const { data, error } = await supabase.rpc('update_admin_setting', {
    p_key: key,
    p_value: value,
  });
  if (error) {
    throw new Error(error.message);
  }
  return data as { key: string; value: number };
}

export interface AiQuotaCheckResult {
  allowed: boolean;
  used: number;
  limit: number;
  remaining: number;
  is_admin?: boolean;
  message?: string;
}

export async function consumeAiTranscribeQuota(
  audioBytes: number,
  language: string
): Promise<AiQuotaCheckResult | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('consume_ai_transcribe_quota', {
    p_audio_bytes: Math.max(0, Math.round(audioBytes)),
    p_language: language || 'auto',
  });
  if (error) {
    // If migration has not been applied yet, do not crash existing transcription flow
    if (error.code === 'PGRST202' || error.message.includes('consume_ai_transcribe_quota')) {
      return null;
    }
    throw new Error(error.message);
  }
  return data as AiQuotaCheckResult;
}
