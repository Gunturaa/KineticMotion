-- ============================================================================
-- KINETIC (kinetic.web.id)
-- Private Administrator Analytics, Admin Allowlist & Database-Side Quota Guard
-- Follow Supabase Security & Postgres Best Practices:
--   1. RLS enabled on all public tables.
--   2. Zero public SELECT/UPDATE/DELETE access on admin_users & analytics_events.
--   3. SECURITY DEFINER RPCs lock search_path = '' and verify auth.uid() against
--      auth.users + public.admin_users (never trusting user-editable metadata).
--   4. Execute revoked from PUBLIC and anon on admin RPCs.
-- ============================================================================

-- 1. Private Admin Allowlist (no public policies = invisible via Data API)
CREATE TABLE IF NOT EXISTS public.admin_users (
  email TEXT PRIMARY KEY CHECK (length(email) <= 254 AND email = lower(trim(email))),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;

-- Revoke direct table privileges from API roles as defense-in-depth
REVOKE ALL ON TABLE public.admin_users FROM anon, authenticated;

-- 2. Privacy-Friendly Analytics Events (write-only for visitors, read-only via admin RPC)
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

-- Performance indexes for fast time-window admin aggregations
CREATE INDEX IF NOT EXISTS idx_analytics_events_created_at
  ON public.analytics_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_type_created
  ON public.analytics_events (event_type, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_analytics_events_session_created
  ON public.analytics_events (session_id, created_at DESC);

-- Visitors (anon & signed-in) may ONLY insert events; never read/modify/delete rows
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

-- 3. Admin Verification Helper (checks verified auth.users email against admin_users)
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

-- 4. Admin-Only Aggregated Analytics RPC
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
  v_result JSONB;
BEGIN
  IF NOT public.is_current_user_admin() THEN
    RAISE EXCEPTION 'permission denied for admin analytics' USING ERRCODE = '42501';
  END IF;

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
      'total_cloud_projects', (SELECT count(*) FROM public.projects)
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

-- 5. Database-Enforced Free Project Quota Trigger (prevents client-side bypass via PostgREST)
CREATE OR REPLACE FUNCTION public.enforce_free_project_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_count INT;
BEGIN
  SELECT count(*) INTO v_count
    FROM public.projects
   WHERE user_id = NEW.user_id;

  IF v_count >= 10 THEN
    RAISE EXCEPTION 'Free plan limit reached: maximum 10 cloud projects per account.'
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

-- 6. IMPORTANT: Register your admin email below!
-- Replace with your actual Supabase / Google login email and run once:
-- INSERT INTO public.admin_users (email) VALUES ('emailkamu@gmail.com') ON CONFLICT DO NOTHING;
