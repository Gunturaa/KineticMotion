-- ============================================================================
-- KINETIC (kinetic.web.id)
-- Private Administrator Analytics, Supabase Storage Meter, AI Transcribe Quota
-- & Database-Side Project Limit Guard
-- Follow Supabase Security & Postgres Best Practices:
--   1. RLS enabled on all public tables.
--   2. Zero public SELECT/UPDATE/DELETE access on admin_users, app_settings,
--      ai_transcribe_usage, and analytics_events.
--   3. SECURITY DEFINER RPCs lock search_path = '' and verify auth.uid() against
--      auth.users + public.admin_users (never trusting user-editable metadata).
--   4. Execute revoked from PUBLIC and anon on admin & quota RPCs.
-- ============================================================================

-- 1. Private Admin Allowlist (no public policies = invisible via Data API)
CREATE TABLE IF NOT EXISTS public.admin_users (
  email TEXT PRIMARY KEY CHECK (length(email) <= 254 AND email = lower(trim(email))),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_users FROM anon, authenticated;

-- 2. Runtime App Settings (configurable by admin from /admin)
CREATE TABLE IF NOT EXISTS public.app_settings (
  key TEXT PRIMARY KEY CHECK (length(key) <= 64),
  int_value INT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.app_settings FROM anon, authenticated;

INSERT INTO public.app_settings (key, int_value)
VALUES
  ('ai_transcribe_daily_limit', 5),
  ('storage_quota_mb', 1024),
  ('max_cloud_projects_per_user', 10)
ON CONFLICT (key) DO NOTHING;

-- 3. Per-User AI Transcribe Usage Log (enforces daily rate limits)
CREATE TABLE IF NOT EXISTS public.ai_transcribe_usage (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  audio_bytes INT NOT NULL DEFAULT 0 CHECK (audio_bytes >= 0),
  language TEXT NOT NULL DEFAULT 'auto' CHECK (length(language) <= 16)
);

ALTER TABLE public.ai_transcribe_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.ai_transcribe_usage FROM anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_ai_transcribe_usage_user_created
  ON public.ai_transcribe_usage (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_transcribe_usage_created
  ON public.ai_transcribe_usage (created_at DESC);

-- 4. Privacy-Friendly Analytics Events (write-only for visitors, read-only via admin RPC)
CREATE TABLE IF NOT EXISTS public.analytics_events (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'page_view',
      'template_select',
      'export_start',
      'export_complete',
      'demo_audio_load',
      'ai_transcribe',
      'google_login_click'
    )
  ),
  path TEXT NOT NULL CHECK (length(path) <= 120),
  session_id TEXT NOT NULL CHECK (length(session_id) BETWEEN 8 AND 64),
  user_id UUID NULL DEFAULT auth.uid(),
  device_type TEXT NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('mobile', 'tablet', 'desktop')),
  referrer TEXT NULL CHECK (referrer IS NULL OR length(referrer) <= 180),
  lang TEXT NOT NULL DEFAULT 'id' CHECK (lang IN ('id', 'en')),
  theme TEXT NOT NULL DEFAULT 'dark' CHECK (theme IN ('light', 'dark')),
  meta JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(meta::text) <= 1024)
);

ALTER TABLE public.analytics_events ENABLE ROW LEVEL SECURITY;

CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at
  ON public.analytics_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_type_created
  ON public.analytics_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_session_created
  ON public.analytics_events (session_id, created_at DESC);

GRANT INSERT ON TABLE public.analytics_events TO anon, authenticated;
REVOKE SELECT, UPDATE, DELETE ON TABLE public.analytics_events FROM anon, authenticated;

DROP POLICY IF EXISTS "Allow validated analytics insert" ON public.analytics_events;
CREATE POLICY "Allow validated analytics insert"
  ON public.analytics_events
  FOR INSERT
  TO anon, authenticated
  WITH CHECK (
    (user_id IS NULL OR user_id = (SELECT auth.uid()))
    AND length(session_id) BETWEEN 8 AND 64
    AND length(path) <= 120
  );

-- 5. Admin Verification Helper (checks verified auth.users email against admin_users)
CREATE OR REPLACE FUNCTION public.is_current_user_admin()
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
BEGIN
  IF v_uid IS NULL THEN
    RETURN FALSE;
  END IF;

  SELECT lower(trim(u.email))
    INTO v_email
    FROM auth.users u
   WHERE u.id = v_uid;

  IF v_email IS NULL THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
      FROM public.admin_users a
     WHERE a.email = v_email
  );
END;
$$;

REVOKE ALL ON FUNCTION public.is_current_user_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_user_admin() TO authenticated;

-- 6. AI Transcribe Daily Rate-Limit Guard & Usage Recorder
CREATE OR REPLACE FUNCTION public.consume_ai_transcribe_quota(
  p_audio_bytes INT DEFAULT 0,
  p_language TEXT DEFAULT 'auto'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_is_admin BOOLEAN;
  v_limit INT;
  v_today TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta';
  v_used INT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_is_admin := public.is_current_user_admin();

  SELECT COALESCE(int_value, 5)
    INTO v_limit
    FROM public.app_settings
   WHERE key = 'ai_transcribe_daily_limit';

  IF v_limit IS NULL THEN
    v_limit := 5;
  END IF;

  SELECT count(*)
    INTO v_used
    FROM public.ai_transcribe_usage
   WHERE user_id = v_uid
     AND created_at >= v_today;

  IF NOT v_is_admin AND v_limit <= 0 THEN
    RETURN jsonb_build_object(
      'allowed', FALSE,
      'used', v_used,
      'limit', 0,
      'remaining', 0,
      'is_admin', FALSE,
      'message', 'AI Transcribe sedang dinonaktifkan sementara oleh admin. Gunakan Cari Lirik LRCLIB.'
    );
  END IF;

  IF NOT v_is_admin AND v_used >= v_limit THEN
    RETURN jsonb_build_object(
      'allowed', FALSE,
      'used', v_used,
      'limit', v_limit,
      'remaining', 0,
      'is_admin', FALSE,
      'message', format('Batas AI Transcribe harian (%sx/hari) sudah tercapai. Coba lagi besok atau gunakan Cari Lirik LRCLIB.', v_limit)
    );
  END IF;

  INSERT INTO public.ai_transcribe_usage (user_id, audio_bytes, language)
  VALUES (
    v_uid,
    GREATEST(0, COALESCE(p_audio_bytes, 0)),
    left(COALESCE(NULLIF(trim(p_language), ''), 'auto'), 16)
  );

  RETURN jsonb_build_object(
    'allowed', TRUE,
    'used', v_used + 1,
    'limit', v_limit,
    'remaining', CASE WHEN v_is_admin THEN 999 ELSE GREATEST(0, v_limit - (v_used + 1)) END,
    'is_admin', v_is_admin
  );
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_transcribe_quota(INT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consume_ai_transcribe_quota(INT, TEXT) TO authenticated;

-- 7. Admin Setting Updater (e.g. adjust AI Transcribe daily limit live from /admin)
CREATE OR REPLACE FUNCTION public.update_admin_setting(p_key TEXT, p_value INT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clamped INT;
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'permission denied for admin settings' USING ERRCODE = '42501';
  END IF;

  IF p_key = 'ai_transcribe_daily_limit' THEN
    v_clamped := GREATEST(0, LEAST(COALESCE(p_value, 5), 500));
  ELSIF p_key = 'storage_quota_mb' THEN
    v_clamped := GREATEST(100, LEAST(COALESCE(p_value, 1024), 102400));
  ELSIF p_key = 'max_cloud_projects_per_user' THEN
    v_clamped := GREATEST(1, LEAST(COALESCE(p_value, 10), 200));
  ELSE
    RAISE EXCEPTION 'Unsupported setting key: %', p_key USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.app_settings (key, int_value, updated_at)
  VALUES (p_key, v_clamped, now())
  ON CONFLICT (key) DO UPDATE
    SET int_value = EXCLUDED.int_value,
        updated_at = now();

  RETURN jsonb_build_object('key', p_key, 'value', v_clamped, 'updated_at', now());
END;
$$;

REVOKE ALL ON FUNCTION public.update_admin_setting(TEXT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_admin_setting(TEXT, INT) TO authenticated;

-- 8. Admin-Only Aggregated Analytics, Storage Meter & AI Transcribe Quota RPC
CREATE OR REPLACE FUNCTION public.get_admin_analytics(days_back INT DEFAULT 30)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_days INT := GREATEST(1, LEAST(COALESCE(days_back, 30), 90));
  v_since TIMESTAMPTZ := now() - make_interval(days => v_days);
  v_today TIMESTAMPTZ := date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta';
  v_ai_limit INT;
  v_storage_quota_mb INT;
  v_max_projects INT;
  v_result JSONB;
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'permission denied for admin analytics' USING ERRCODE = '42501';
  END IF;

  SELECT COALESCE(int_value, 5) INTO v_ai_limit
    FROM public.app_settings WHERE key = 'ai_transcribe_daily_limit';
  SELECT COALESCE(int_value, 1024) INTO v_storage_quota_mb
    FROM public.app_settings WHERE key = 'storage_quota_mb';
  SELECT COALESCE(int_value, 10) INTO v_max_projects
    FROM public.app_settings WHERE key = 'max_cloud_projects_per_user';

  SELECT jsonb_build_object(
    'days_back', v_days,
    'generated_at', now(),
    'overview', jsonb_build_object(
      'views_today', (
        SELECT count(*) FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_today
      ),
      'visitors_today', (
        SELECT count(DISTINCT session_id) FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_today
      ),
      'views_period', (
        SELECT count(*) FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_since
      ),
      'visitors_period', (
        SELECT count(DISTINCT session_id) FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_since
      ),
      'exports_completed', (
        SELECT count(*) FROM public.analytics_events
        WHERE event_type = 'export_complete' AND created_at >= v_since
      ),
      'exports_started', (
        SELECT count(*) FROM public.analytics_events
        WHERE event_type = 'export_start' AND created_at >= v_since
      ),
      'template_clicks', (
        SELECT count(*) FROM public.analytics_events
        WHERE event_type = 'template_select' AND created_at >= v_since
      ),
      'demo_audio_loads', (
        SELECT count(*) FROM public.analytics_events
        WHERE event_type = 'demo_audio_load' AND created_at >= v_since
      ),
      'total_users', (SELECT count(*) FROM auth.users),
      'new_users_period', (SELECT count(*) FROM auth.users WHERE created_at >= v_since),
      'total_cloud_projects', (SELECT count(*) FROM public.projects),
      'max_cloud_projects_per_user', COALESCE(v_max_projects, 10)
    ),
    'storage', jsonb_build_object(
      'bucket', 'project-media',
      'quota_mb', COALESCE(v_storage_quota_mb, 1024),
      'total_bytes', COALESCE((
        SELECT sum(COALESCE((metadata->>'size')::bigint, 0))
        FROM storage.objects
        WHERE bucket_id = 'project-media'
      ), 0),
      'total_files', (
        SELECT count(*)
        FROM storage.objects
        WHERE bucket_id = 'project-media'
      ),
      'audio_bytes', COALESCE((
        SELECT sum(COALESCE((metadata->>'size')::bigint, 0))
        FROM storage.objects
        WHERE bucket_id = 'project-media' AND name LIKE '%/audio.%'
      ), 0),
      'audio_files', (
        SELECT count(*)
        FROM storage.objects
        WHERE bucket_id = 'project-media' AND name LIKE '%/audio.%'
      ),
      'media_bytes', COALESCE((
        SELECT sum(COALESCE((metadata->>'size')::bigint, 0))
        FROM storage.objects
        WHERE bucket_id = 'project-media' AND name NOT LIKE '%/audio.%'
      ), 0),
      'media_files', (
        SELECT count(*)
        FROM storage.objects
        WHERE bucket_id = 'project-media' AND name NOT LIKE '%/audio.%'
      ),
      'db_size_bytes', pg_database_size(current_database()),
      'top_users', COALESCE((
        SELECT jsonb_agg(row_to_json(su))
        FROM (
          SELECT
            COALESCE(u.email, split_part(o.name, '/', 1)) AS email,
            count(*) AS files,
            sum(COALESCE((o.metadata->>'size')::bigint, 0)) AS bytes
          FROM storage.objects o
          LEFT JOIN auth.users u
            ON split_part(o.name, '/', 1) ~* '^[0-9a-f-]{36}$'
           AND u.id = split_part(o.name, '/', 1)::uuid
          WHERE o.bucket_id = 'project-media'
          GROUP BY 1
          ORDER BY bytes DESC
          LIMIT 8
        ) su
      ), '[]'::jsonb)
    ),
    'ai_transcribe', jsonb_build_object(
      'daily_limit', COALESCE(v_ai_limit, 5),
      'used_today', (
        SELECT count(*) FROM public.ai_transcribe_usage
        WHERE created_at >= v_today
      ),
      'used_period', (
        SELECT count(*) FROM public.ai_transcribe_usage
        WHERE created_at >= v_since
      ),
      'unique_users_period', (
        SELECT count(DISTINCT user_id) FROM public.ai_transcribe_usage
        WHERE created_at >= v_since
      ),
      'total_audio_bytes_period', COALESCE((
        SELECT sum(audio_bytes)::bigint FROM public.ai_transcribe_usage
        WHERE created_at >= v_since
      ), 0),
      'top_users_today', COALESCE((
        SELECT jsonb_agg(row_to_json(au))
        FROM (
          SELECT
            COALESCE(u.email, a.user_id::text) AS email,
            count(*) AS used_today
          FROM public.ai_transcribe_usage a
          LEFT JOIN auth.users u ON u.id = a.user_id
          WHERE a.created_at >= v_today
          GROUP BY 1
          ORDER BY used_today DESC
          LIMIT 8
        ) au
      ), '[]'::jsonb)
    ),
    'daily_series', COALESCE((
      SELECT jsonb_agg(row_to_json(d) ORDER BY d.day ASC)
      FROM (
        SELECT
          to_char((created_at AT TIME ZONE 'Asia/Jakarta')::date, 'YYYY-MM-DD') AS day,
          count(*) FILTER (WHERE event_type = 'page_view') AS views,
          count(DISTINCT session_id) FILTER (WHERE event_type = 'page_view') AS visitors,
          count(*) FILTER (WHERE event_type = 'export_complete') AS exports
        FROM public.analytics_events
        WHERE created_at >= now() - interval '14 days'
        GROUP BY 1
      ) d
    ), '[]'::jsonb),
    'top_pages', COALESCE((
      SELECT jsonb_agg(row_to_json(p))
      FROM (
        SELECT path, count(*) AS views, count(DISTINCT session_id) AS visitors
        FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_since
        GROUP BY path
        ORDER BY views DESC
        LIMIT 10
      ) p
    ), '[]'::jsonb),
    'top_templates', COALESCE((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT
          COALESCE(meta->>'templateName', meta->>'templateId', 'unknown') AS name,
          COALESCE(meta->>'templateId', 'unknown') AS template_id,
          count(*) AS uses
        FROM public.analytics_events
        WHERE event_type = 'template_select' AND created_at >= v_since
        GROUP BY 1, 2
        ORDER BY uses DESC
        LIMIT 10
      ) t
    ), '[]'::jsonb),
    'devices', COALESCE((
      SELECT jsonb_agg(row_to_json(dv))
      FROM (
        SELECT device_type, count(DISTINCT session_id) AS visitors
        FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_since
        GROUP BY device_type
        ORDER BY visitors DESC
      ) dv
    ), '[]'::jsonb),
    'languages', COALESCE((
      SELECT jsonb_agg(row_to_json(lg))
      FROM (
        SELECT lang, count(DISTINCT session_id) AS visitors
        FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_since
        GROUP BY lang
        ORDER BY visitors DESC
      ) lg
    ), '[]'::jsonb),
    'referrers', COALESCE((
      SELECT jsonb_agg(row_to_json(rf))
      FROM (
        SELECT COALESCE(NULLIF(referrer, ''), 'Direct / Bookmark') AS source, count(DISTINCT session_id) AS visitors
        FROM public.analytics_events
        WHERE event_type = 'page_view' AND created_at >= v_since
        GROUP BY 1
        ORDER BY visitors DESC
        LIMIT 8
      ) rf
    ), '[]'::jsonb),
    'exports_by_format', COALESCE((
      SELECT jsonb_agg(row_to_json(ex))
      FROM (
        SELECT
          COALESCE(meta->>'format', 'mp4') AS format,
          COALESCE(meta->>'resolution', '1080p') AS resolution,
          count(*) AS total
        FROM public.analytics_events
        WHERE event_type = 'export_complete' AND created_at >= v_since
        GROUP BY 1, 2
        ORDER BY total DESC
      ) ex
    ), '[]'::jsonb),
    'recent_events', COALESCE((
      SELECT jsonb_agg(row_to_json(re))
      FROM (
        SELECT id, created_at, event_type, path, device_type, referrer, lang, meta
        FROM public.analytics_events
        ORDER BY created_at DESC
        LIMIT 25
      ) re
    ), '[]'::jsonb)
  ) INTO v_result;

  RETURN v_result;
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_analytics(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_analytics(INT) TO authenticated;

-- 9. Database-Enforced Free Project Quota Trigger (reads dynamic limit from app_settings)
CREATE OR REPLACE FUNCTION public.enforce_free_project_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INT;
  v_limit INT;
BEGIN
  SELECT COALESCE(int_value, 10)
    INTO v_limit
    FROM public.app_settings
   WHERE key = 'max_cloud_projects_per_user';

  SELECT count(*) INTO v_count
    FROM public.projects
   WHERE user_id = NEW.user_id;

  IF v_count >= COALESCE(v_limit, 10) THEN
    RAISE EXCEPTION 'Free plan limit reached: maximum % cloud projects per account.', COALESCE(v_limit, 10)
      USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_free_project_limit ON public.projects;
CREATE TRIGGER trg_enforce_free_project_limit
  BEFORE INSERT ON public.projects
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_free_project_limit();

-- 10. Anti-Spam Rate Limit on Analytics Events (max 60 events / session / minute)
CREATE OR REPLACE FUNCTION public.enforce_analytics_rate_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_recent_count INT;
BEGIN
  SELECT count(*)
    INTO v_recent_count
    FROM public.analytics_events
   WHERE session_id = NEW.session_id
     AND created_at >= now() - interval '1 minute';

  IF v_recent_count >= 60 THEN
    RAISE EXCEPTION 'analytics rate limit exceeded' USING ERRCODE = 'P0001';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_analytics_rate_limit ON public.analytics_events;
CREATE TRIGGER trg_enforce_analytics_rate_limit
  BEFORE INSERT ON public.analytics_events
  FOR EACH ROW
  EXECUTE FUNCTION public.enforce_analytics_rate_limit();

-- 11. Admin Cleanup Helper for Old Analytics Events
CREATE OR REPLACE FUNCTION public.cleanup_old_analytics(retention_days INT DEFAULT 90)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted INT := 0;
  v_days INT := GREATEST(7, LEAST(COALESCE(retention_days, 90), 365));
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'permission denied for analytics cleanup' USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.analytics_events
   WHERE created_at < now() - make_interval(days => v_days);
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  RETURN v_deleted;
END;
$$;

REVOKE ALL ON FUNCTION public.cleanup_old_analytics(INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_old_analytics(INT) TO authenticated;

-- 12. IMPORTANT: Register your admin email below!
-- Replace with your actual Supabase / Google login email and run once:
-- INSERT INTO public.admin_users (email) VALUES ('emailkamu@gmail.com') ON CONFLICT DO NOTHING;
