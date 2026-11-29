import React, { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  AdminAnalyticsPayload,
  checkIsCurrentUserAdmin,
  fetchAdminAnalytics,
  updateAdminSetting,
} from '../../lib/analytics';
import type { AppLang } from '../../lib/i18n';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import type { SaasRoute } from './TemplatePreviewCanvas';

interface AdminPageProps {
  theme: SaasTheme;
  lang: AppLang;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onOpenAuth: () => void;
}

function formatEventTime(iso: string, lang: AppLang): string {
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(2)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatEventLabel(type: string, lang: AppLang): string {
  const mapId: Record<string, string> = {
    page_view: 'Kunjungan Halaman',
    template_select: 'Pilih Template',
    export_start: 'Mulai Export',
    export_complete: 'Export Selesai',
    demo_audio_load: 'Audio Demo',
    ai_transcribe: 'AI Transcribe',
    google_login_click: 'Klik Login Google',
  };
  const mapEn: Record<string, string> = {
    page_view: 'Page View',
    template_select: 'Template Selected',
    export_start: 'Export Started',
    export_complete: 'Export Completed',
    demo_audio_load: 'Demo Audio',
    ai_transcribe: 'AI Transcribe',
    google_login_click: 'Google Login Click',
  };
  return (lang === 'en' ? mapEn : mapId)[type] || type;
}

export const AdminPage: React.FC<AdminPageProps> = ({
  theme,
  lang,
  user,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onOpenAuth,
}) => {
  const [daysBack, setDaysBack] = useState<number>(30);
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [data, setData] = useState<AdminAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [aiLimitDraft, setAiLimitDraft] = useState<string>('5');
  const [savingLimit, setSavingLimit] = useState<boolean>(false);
  const [limitNotice, setLimitNotice] = useState<string | null>(null);

  const loadAnalytics = useCallback(
    async (period: number) => {
      if (!user) {
        setIsAdmin(false);
        setData(null);
        return;
      }
      setLoading(true);
      setErrorMsg(null);
      try {
        const ok = await checkIsCurrentUserAdmin();
        setIsAdmin(ok);
        if (!ok) {
          setData(null);
          return;
        }
        const payload = await fetchAdminAnalytics(period);
        setData(payload);
        if (payload.ai_transcribe) {
          setAiLimitDraft(String(payload.ai_transcribe.daily_limit));
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : lang === 'en'
              ? 'Failed to load analytics.'
              : 'Gagal memuat data analitik.'
        );
      } finally {
        setLoading(false);
      }
    },
    [lang, user]
  );

  useEffect(() => {
    void loadAnalytics(daysBack);
  }, [daysBack, loadAnalytics]);

  const handleSaveAiLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = parseInt(aiLimitDraft, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 500) {
      setLimitNotice(
        lang === 'en'
          ? 'Enter a number between 0 and 500.'
          : 'Masukkan angka antara 0 sampai 500.'
      );
      return;
    }
    setSavingLimit(true);
    setLimitNotice(null);
    try {
      const updated = await updateAdminSetting('ai_transcribe_daily_limit', parsed);
      setLimitNotice(
        lang === 'en'
          ? `Saved! AI Transcribe limit is now ${updated.value}/day per user.`
          : `Tersimpan! Limit AI Transcribe sekarang ${updated.value}x/hari per akun.`
      );
      await loadAnalytics(daysBack);
    } catch (err) {
      setLimitNotice(
        err instanceof Error
          ? err.message
          : lang === 'en'
            ? 'Failed to update limit.'
            : 'Gagal memperbarui limit.'
      );
    } finally {
      setSavingLimit(false);
    }
  };

  const maxDailyViews = Math.max(
    1,
    ...(data?.daily_series?.map((d) => Math.max(d.views, d.visitors)) ?? [1])
  );

  const storageQuotaBytes = (data?.storage?.quota_mb ?? 1024) * 1024 * 1024;
  const storageUsedBytes = data?.storage?.total_bytes ?? 0;
  const storagePct = Math.min(100, Math.round((storageUsedBytes / Math.max(1, storageQuotaBytes)) * 1000) / 10);

  const isEn = lang === 'en';

  return (
    <div className="saas-page-shell" data-theme={theme}>
      <SaasNavbar
        currentRoute="/admin"
        theme={theme}
        lang={lang}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-dashboard-main">
        <header className="saas-page-header">
          <div>
            <h1>{isEn ? 'Administrator Analytics' : 'Panel Analitik Administrator'}</h1>
            <p>
              {isEn
                ? 'Private traffic, Supabase storage usage, AI Transcribe daily limits, template popularity, and registered accounts for kinetic.web.id.'
                : 'Pantau pengunjung harian, pemakaian Supabase Storage, kuota & limit AI Transcribe, template terpopuler, dan akun terdaftar di kinetic.web.id.'}
            </p>
          </div>

          {user && isAdmin && (
            <div className="saas-header-cta-group">
              <div className="saas-seg-group" role="group" aria-label={isEn ? 'Date range' : 'Rentang waktu'}>
                {[7, 30, 90].map((d) => (
                  <button
                    key={d}
                    type="button"
                    className={daysBack === d ? 'is-active' : ''}
                    aria-pressed={daysBack === d}
                    onClick={() => setDaysBack(d)}
                  >
                    {d} {isEn ? 'Days' : 'Hari'}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="saas-btn-outline saas-btn-sm"
                onClick={() => void loadAnalytics(daysBack)}
                disabled={loading}
              >
                {loading ? (isEn ? 'Refreshing...' : 'Memuat...') : 'Refresh'}
              </button>
            </div>
          )}
        </header>

        {!user ? (
          <section className="saas-guest-card">
            <div className="saas-guest-copy">
              <h2>{isEn ? 'Administrator sign-in required' : 'Login Administrator Diperlukan'}</h2>
              <p>
                {isEn
                  ? 'This analytics panel is restricted to verified admin emails stored in the database allowlist.'
                  : 'Halaman ini terkunci di level database (RLS + RPC) dan hanya bisa dibuka oleh email pemilik yang terdaftar di tabel admin_users.'}
              </p>
            </div>
            <div className="saas-guest-actions">
              <button type="button" className="saas-btn-primary saas-btn-lg" onClick={onOpenAuth}>
                {isEn ? 'Sign In as Admin' : 'Masuk Sebagai Admin'}
              </button>
            </div>
          </section>
        ) : loading && isAdmin === null ? (
          <div className="saas-empty-state" role="status">
            <p>{isEn ? 'Verifying administrator permissions...' : 'Memverifikasi izin administrator...'}</p>
          </div>
        ) : isAdmin === false ? (
          <section className="saas-empty-state" role="alert">
            <h2>{isEn ? 'Access Denied (Admin Only)' : 'Akses Ditolak (Khusus Administrator)'}</h2>
            <p>
              {isEn
                ? `Signed in as ${user.email}, which is not listed in public.admin_users. If this is your owner account, run the SQL migration and add your email once in Supabase SQL Editor:`
                : `Akun ${user.email} belum terdaftar di tabel public.admin_users. Jika ini akun pemilik web, jalankan migrasi SQL lalu daftarkan emailmu sekali di Supabase SQL Editor:`}
            </p>
            <pre className="saas-admin-sql">
              {`INSERT INTO public.admin_users (email)\nVALUES ('${(user.email || 'emailkamu@gmail.com').toLowerCase()}')\nON CONFLICT DO NOTHING;`}
            </pre>
            <button
              type="button"
              className="saas-btn-outline"
              onClick={() => void loadAnalytics(daysBack)}
            >
              {isEn ? 'Re-check Admin Access' : 'Cek Ulang Akses Admin'}
            </button>
          </section>
        ) : errorMsg ? (
          <div className="saas-error-banner" role="alert">
            <span>{errorMsg}</span>
            <button
              type="button"
              className="saas-btn-outline saas-btn-sm"
              onClick={() => void loadAnalytics(daysBack)}
            >
              {isEn ? 'Retry' : 'Coba Lagi'}
            </button>
          </div>
        ) : !data ? (
          <div className="saas-empty-state" role="status">
            <p>{isEn ? 'Loading analytics...' : 'Memuat data analitik...'}</p>
          </div>
        ) : (
          <>
            {/* OVERVIEW METRICS */}
            <section className="saas-admin-kpi-grid" aria-label="Overview Metrics">
              <article className="saas-admin-kpi-card">
                <span className="saas-mono-spec">{isEn ? 'Today (WIB)' : 'Hari Ini (WIB)'}</span>
                <strong>{data.overview.visitors_today.toLocaleString()}</strong>
                <span className="saas-admin-kpi-sub">
                  {isEn ? 'Unique visitors' : 'Pengunjung unik'} · {data.overview.views_today} views
                </span>
              </article>

              <article className="saas-admin-kpi-card">
                <span className="saas-mono-spec">
                  {isEn ? `Last ${data.days_back} Days` : `${data.days_back} Hari Terakhir`}
                </span>
                <strong>{data.overview.visitors_period.toLocaleString()}</strong>
                <span className="saas-admin-kpi-sub">
                  {isEn ? 'Unique visitors' : 'Pengunjung unik'} · {data.overview.views_period} views
                </span>
              </article>

              <article className="saas-admin-kpi-card">
                <span className="saas-mono-spec">{isEn ? 'Video Exports' : 'Export Video'}</span>
                <strong>{data.overview.exports_completed.toLocaleString()}</strong>
                <span className="saas-admin-kpi-sub">
                  {isEn ? 'Completed' : 'Selesai'} / {data.overview.exports_started}{' '}
                  {isEn ? 'started' : 'dimulai'}
                </span>
              </article>

              <article className="saas-admin-kpi-card">
                <span className="saas-mono-spec">{isEn ? 'Registered Accounts' : 'Akun Terdaftar'}</span>
                <strong>{data.overview.total_users.toLocaleString()}</strong>
                <span className="saas-admin-kpi-sub">
                  +{data.overview.new_users_period} {isEn ? 'new' : 'baru'} ·{' '}
                  {data.overview.total_cloud_projects} {isEn ? 'cloud projects' : 'proyek cloud'}
                </span>
              </article>
            </section>

            {/* SUPABASE STORAGE & AI TRANSCRIBE QUOTA PANELS */}
            <div className="saas-admin-split-grid">
              {/* SUPABASE STORAGE PANEL */}
              <section className="saas-admin-panel" aria-labelledby="storage-panel-heading">
                <div className="saas-admin-panel-head">
                  <h2 id="storage-panel-heading">
                    {isEn ? 'Supabase Storage & Database' : 'Pemakaian Supabase Storage & Database'}
                  </h2>
                  <span className="saas-mono-spec">
                    {formatBytes(storageUsedBytes)} / {data.storage?.quota_mb ?? 1024} MB ({storagePct}%)
                  </span>
                </div>

                <div className="saas-admin-meter-track" aria-label="Storage usage">
                  <div
                    className={`saas-admin-meter-fill ${storagePct >= 80 ? 'is-warn' : ''}`}
                    style={{ width: `${Math.max(storageUsedBytes > 0 ? 2 : 0, storagePct)}%` }}
                  />
                </div>

                <dl className="saas-admin-stat-grid">
                  <div>
                    <dt>{isEn ? 'Total Files' : 'Total File'}</dt>
                    <dd>{data.storage?.total_files ?? 0}</dd>
                  </div>
                  <div>
                    <dt>{isEn ? 'Audio (MP3/WAV)' : 'Audio (MP3/WAV)'}</dt>
                    <dd>
                      {formatBytes(data.storage?.audio_bytes ?? 0)} ({data.storage?.audio_files ?? 0})
                    </dd>
                  </div>
                  <div>
                    <dt>{isEn ? 'Media Layers' : 'Media Layer'}</dt>
                    <dd>
                      {formatBytes(data.storage?.media_bytes ?? 0)} ({data.storage?.media_files ?? 0})
                    </dd>
                  </div>
                  <div>
                    <dt>{isEn ? 'Postgres DB Size' : 'Ukuran DB Postgres'}</dt>
                    <dd>{formatBytes(data.storage?.db_size_bytes ?? 0)}</dd>
                  </div>
                </dl>

                {data.storage && data.storage.top_users.length > 0 && (
                  <>
                    <span className="saas-mono-spec">
                      {isEn ? 'Top Storage Accounts' : 'Akun Pemakai Storage Terbesar'}
                    </span>
                    <ul className="saas-admin-list">
                      {data.storage.top_users.map((u) => (
                        <li key={u.email}>
                          <span>{u.email}</span>
                          <span className="saas-mono-spec">
                            {formatBytes(u.bytes)} · {u.files} file
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>

              {/* AI TRANSCRIBE USAGE & LIMIT CONTROL PANEL */}
              <section className="saas-admin-panel" aria-labelledby="ai-panel-heading">
                <div className="saas-admin-panel-head">
                  <h2 id="ai-panel-heading">
                    {isEn ? 'AI Transcribe Usage & Daily Limit' : 'Pemakaian & Limit AI Transcribe'}
                  </h2>
                  <span className="saas-mono-spec">
                    {data.ai_transcribe?.daily_limit === 0
                      ? isEn
                        ? 'Paused (0/day)'
                        : 'Dijeda (0/hari)'
                      : `${data.ai_transcribe?.daily_limit ?? 5}x / ${isEn ? 'user / day' : 'akun / hari'}`}
                  </span>
                </div>

                <dl className="saas-admin-stat-grid">
                  <div>
                    <dt>{isEn ? 'Runs Today (WIB)' : 'Dipakai Hari Ini'}</dt>
                    <dd>{data.ai_transcribe?.used_today ?? 0}x</dd>
                  </div>
                  <div>
                    <dt>{isEn ? `Runs (${data.days_back}d)` : `Total (${data.days_back} hr)`}</dt>
                    <dd>{data.ai_transcribe?.used_period ?? 0}x</dd>
                  </div>
                  <div>
                    <dt>{isEn ? 'Unique Users' : 'Akun Unik'}</dt>
                    <dd>{data.ai_transcribe?.unique_users_period ?? 0}</dd>
                  </div>
                  <div>
                    <dt>{isEn ? 'Audio Processed' : 'Audio Diproses'}</dt>
                    <dd>{formatBytes(data.ai_transcribe?.total_audio_bytes_period ?? 0)}</dd>
                  </div>
                </dl>

                <form className="saas-admin-limit-form" onSubmit={handleSaveAiLimit}>
                  <label htmlFor="admin-ai-limit-input" className="saas-field-label">
                    {isEn
                      ? 'Daily limit per user (0 = temporarily pause, admin is exempt)'
                      : 'Limit harian per akun (0 = jeda sementara, admin bebas limit)'}
                  </label>
                  <div className="saas-admin-limit-row">
                    <input
                      id="admin-ai-limit-input"
                      type="number"
                      min={0}
                      max={500}
                      className="saas-search-input saas-admin-limit-input"
                      value={aiLimitDraft}
                      onChange={(e) => setAiLimitDraft(e.target.value)}
                    />
                    <button
                      type="submit"
                      className="saas-btn-primary saas-btn-sm"
                      disabled={savingLimit}
                    >
                      {savingLimit
                        ? isEn
                          ? 'Saving...'
                          : 'Menyimpan...'
                        : isEn
                          ? 'Save Limit'
                          : 'Simpan Limit'}
                    </button>
                  </div>
                  {limitNotice && (
                    <p className="saas-admin-limit-note" role="status">
                      {limitNotice}
                    </p>
                  )}
                </form>

                {data.ai_transcribe && data.ai_transcribe.top_users_today.length > 0 && (
                  <>
                    <span className="saas-mono-spec">
                      {isEn ? 'AI Transcribe Usage Today' : 'Pemakai AI Transcribe Hari Ini'}
                    </span>
                    <ul className="saas-admin-list">
                      {data.ai_transcribe.top_users_today.map((u) => (
                        <li key={u.email}>
                          <span>{u.email}</span>
                          <span className="saas-mono-spec">
                            {u.used_today} / {data.ai_transcribe?.daily_limit ?? 5}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}
              </section>
            </div>

            {/* DAILY 14-DAY TRAFFIC CHART */}
            <section className="saas-admin-panel" aria-labelledby="daily-chart-heading">
              <div className="saas-admin-panel-head">
                <h2 id="daily-chart-heading">
                  {isEn ? 'Daily Traffic (Last 14 Days, WIB)' : 'Tren Kunjungan Harian (14 Hari Terakhir, WIB)'}
                </h2>
                <span className="saas-mono-spec">
                  {isEn ? 'Updated' : 'Diperbarui'} {formatEventTime(data.generated_at, lang)}
                </span>
              </div>

              {data.daily_series.length === 0 ? (
                <p className="saas-admin-empty-inline">
                  {isEn
                    ? 'No traffic recorded yet. Visit pages across kinetic.web.id to start collecting live data.'
                    : 'Belum ada data kunjungan tercatat. Kunjungi halaman di kinetic.web.id untuk mulai merekam data.'}
                </p>
              ) : (
                <div className="saas-admin-bars">
                  {data.daily_series.map((d) => {
                    const pct = Math.max(6, Math.round((d.views / maxDailyViews) * 100));
                    return (
                      <div key={d.day} className="saas-admin-bar-row">
                        <span className="saas-mono-spec saas-admin-bar-day">{d.day.slice(5)}</span>
                        <div className="saas-admin-bar-track">
                          <div className="saas-admin-bar-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="saas-mono-spec saas-admin-bar-val">
                          {d.visitors}u / {d.views}v
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* BREAKDOWN PANELS (2-COLUMN) */}
            <div className="saas-admin-split-grid">
              <section className="saas-admin-panel">
                <h2>{isEn ? 'Top Pages' : 'Halaman Paling Ramai'}</h2>
                {data.top_pages.length === 0 ? (
                  <p className="saas-admin-empty-inline">{isEn ? 'No data yet.' : 'Belum ada data.'}</p>
                ) : (
                  <ul className="saas-admin-list">
                    {data.top_pages.map((p) => (
                      <li key={p.path}>
                        <code>{p.path}</code>
                        <span className="saas-mono-spec">
                          {p.visitors} {isEn ? 'users' : 'unik'} · {p.views} views
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="saas-admin-panel">
                <h2>
                  {isEn ? 'Most Used Templates' : 'Template Terpopuler'} ({data.overview.template_clicks})
                </h2>
                {data.top_templates.length === 0 ? (
                  <p className="saas-admin-empty-inline">{isEn ? 'No template clicks yet.' : 'Belum ada klik template.'}</p>
                ) : (
                  <ul className="saas-admin-list">
                    {data.top_templates.map((tpl) => (
                      <li key={tpl.template_id}>
                        <span>{tpl.name}</span>
                        <span className="saas-mono-spec">{tpl.uses}x</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="saas-admin-panel">
                <h2>{isEn ? 'Traffic Sources (Referrers)' : 'Sumber Trafik (Referrer)'}</h2>
                {data.referrers.length === 0 ? (
                  <p className="saas-admin-empty-inline">{isEn ? 'No referrers yet.' : 'Belum ada data.'}</p>
                ) : (
                  <ul className="saas-admin-list">
                    {data.referrers.map((r) => (
                      <li key={r.source}>
                        <span>{r.source}</span>
                        <span className="saas-mono-spec">{r.visitors}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="saas-admin-panel">
                <h2>{isEn ? 'Devices, Languages & Exports' : 'Perangkat, Bahasa & Format Export'}</h2>
                <div className="saas-admin-mini-groups">
                  <div>
                    <span className="saas-mono-spec">{isEn ? 'Devices' : 'Perangkat'}</span>
                    <ul className="saas-admin-list">
                      {data.devices.map((dv) => (
                        <li key={dv.device_type}>
                          <span>{dv.device_type}</span>
                          <span className="saas-mono-spec">{dv.visitors}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <span className="saas-mono-spec">{isEn ? 'Language' : 'Bahasa'}</span>
                    <ul className="saas-admin-list">
                      {data.languages.map((lg) => (
                        <li key={lg.lang}>
                          <span>{lg.lang.toUpperCase()}</span>
                          <span className="saas-mono-spec">{lg.visitors}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <span className="saas-mono-spec">{isEn ? 'Exports' : 'Format Export'}</span>
                    <ul className="saas-admin-list">
                      {data.exports_by_format.length === 0 ? (
                        <li>
                          <span>{isEn ? 'None yet' : 'Belum ada'}</span>
                          <span className="saas-mono-spec">0</span>
                        </li>
                      ) : (
                        data.exports_by_format.map((ex) => (
                          <li key={`${ex.format}-${ex.resolution}`}>
                            <span>
                              {ex.format.toUpperCase()} ({ex.resolution})
                            </span>
                            <span className="saas-mono-spec">{ex.total}</span>
                          </li>
                        ))
                      )}
                    </ul>
                  </div>
                </div>
              </section>
            </div>

            {/* RECENT ACTIVITY LOG */}
            <section className="saas-admin-panel" aria-labelledby="recent-events-heading">
              <h2 id="recent-events-heading">
                {isEn ? 'Recent Activity (Last 25 Events)' : 'Aktivitas Terbaru (25 Event Terakhir)'}
              </h2>
              {data.recent_events.length === 0 ? (
                <p className="saas-admin-empty-inline">{isEn ? 'No events yet.' : 'Belum ada aktivitas.'}</p>
              ) : (
                <div className="saas-doc-table-wrap">
                  <table className="saas-doc-table">
                    <thead>
                      <tr>
                        <th>{isEn ? 'Time' : 'Waktu'}</th>
                        <th>Event</th>
                        <th>{isEn ? 'Page' : 'Halaman'}</th>
                        <th>{isEn ? 'Device' : 'Perangkat'}</th>
                        <th>{isEn ? 'Detail' : 'Detail'}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent_events.map((ev) => (
                        <tr key={ev.id}>
                          <td className="saas-mono-spec">{formatEventTime(ev.created_at, lang)}</td>
                          <td>{formatEventLabel(ev.event_type, lang)}</td>
                          <td>
                            <code>{ev.path}</code>
                          </td>
                          <td>
                            {ev.device_type} · {ev.lang.toUpperCase()}
                          </td>
                          <td className="saas-mono-spec">
                            {ev.meta && Object.keys(ev.meta).length > 0
                              ? Object.entries(ev.meta)
                                  .map(([k, v]) => `${k}: ${String(v)}`)
                                  .join(', ')
                              : ev.referrer || 'direct'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
};
