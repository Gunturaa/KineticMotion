import React, { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AppLang, UI_COPY } from '../../lib/i18n';
import {
  CloudProjectRecord,
  deleteCloudProject,
  listCloudProjects,
} from '../../lib/cloudProjects';
import { isSupabaseConfigured } from '../../lib/supabase';
import { MOTION_TEMPLATES } from '../../templates';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import type { SaasRoute } from './TemplatePreviewCanvas';

interface DashboardPageProps {
  lang: AppLang;
  theme: SaasTheme;
  user: User | null;
  isAdmin?: boolean;
  hasLocalProject: boolean;
  localProjectTitle: string;
  activeCloudProjectId: string | null;
  isBusy: boolean;
  busyMessage: string | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onOpenAuth: () => void;
  onOpenCloudProject: (record: CloudProjectRecord) => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatUpdatedAt(iso: string, lang: AppLang): string {
  try {
    return new Intl.DateTimeFormat(lang === 'en' ? 'en-US' : 'id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  lang,
  theme,
  user,
  isAdmin = false,
  hasLocalProject,
  localProjectTitle,
  activeCloudProjectId,
  isBusy,
  busyMessage,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onOpenAuth,
  onOpenCloudProject,
  onSignOut,
}) => {
  const t = UI_COPY[lang].dashboard;
  const [projects, setProjects] = useState<CloudProjectRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const fetchProjects = useCallback(async () => {
    if (!user || !isSupabaseConfigured) {
      setProjects([]);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await listCloudProjects();
      setProjects(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load cloud projects.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const handleDelete = async (record: CloudProjectRecord) => {
    const confirmed = window.confirm(t.confirmDelete(record.title));
    if (!confirmed) return;
    setDeletingId(record.id);
    setErrorMsg(null);
    try {
      await deleteCloudProject(record);
      setProjects((prev) => prev.filter((p) => p.id !== record.id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete project.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: SaasRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <div className="saas-page-shell" data-theme={theme}>
      <SaasNavbar
        currentRoute="/dashboard"
        lang={lang}
        theme={theme}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-dashboard-main">
        <header className="saas-page-header">
          <div>
            <h1>{t.heading}</h1>
            <p>{user ? t.subSignedIn(user.email || '') : t.subGuest}</p>
          </div>
          <div className="saas-header-cta-group">
            {isAdmin && (
              <a
                href="/admin"
                className="saas-btn-outline"
                onClick={(e) => handleLinkClick(e, '/admin')}
              >
                {lang === 'en' ? 'Admin Analytics' : 'Admin Analitik'}
              </a>
            )}
            <a
              href="/templates"
              className="saas-btn-outline"
              onClick={(e) => handleLinkClick(e, '/templates')}
            >
              {t.chooseTemplate}
            </a>
            <a
              href="/editor"
              className="saas-btn-primary"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              {t.newProject}
            </a>
          </div>
        </header>

        <dl className="saas-workspace-facts" aria-label="Workspace status">
          <div>
            <dt>{t.accessLabel}</dt>
            <dd className="saas-status-free">{t.accessValue}</dd>
          </div>
          <div>
            <dt>{t.templatesLabel}</dt>
            <dd>{t.templatesValue(MOTION_TEMPLATES.length)}</dd>
          </div>
          <div>
            <dt>{t.cloudLabel}</dt>
            <dd>{user ? t.cloudSaved(projects.length) : t.cloudLocalOnly}</dd>
          </div>
        </dl>

        {hasLocalProject && (
          <section className="saas-local-banner" aria-labelledby="local-draft-heading">
            <div>
              <span className="saas-mono-spec">{t.localDraftLabel}</span>
              <h2 id="local-draft-heading">{localProjectTitle || t.lastProjectFallback}</h2>
              <p>{t.localDraftDesc}</p>
            </div>
            <a
              href="/editor"
              className="saas-btn-outline"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              {t.continueInStudio}
            </a>
          </section>
        )}

        {isBusy && busyMessage && (
          <div className="saas-status-banner" role="status">
            {busyMessage}
          </div>
        )}

        {errorMsg && (
          <div className="saas-error-banner" role="alert">
            <span>
              {t.errorPrefix} {errorMsg}
            </span>
            <button type="button" className="saas-btn-outline saas-btn-sm" onClick={fetchProjects}>
              {t.reload}
            </button>
          </div>
        )}

        {!user ? (
          <section className="saas-guest-card" aria-labelledby="guest-cloud-heading">
            <div className="saas-guest-copy">
              <h2 id="guest-cloud-heading">{t.guestHeading}</h2>
              <p>{t.guestDesc(MOTION_TEMPLATES.length)}</p>
            </div>
            <div className="saas-guest-actions">
              <button type="button" className="saas-btn-primary saas-btn-lg" onClick={onOpenAuth}>
                {t.signInFree}
              </button>
              <a
                href="/editor"
                className="saas-btn-outline saas-btn-lg"
                onClick={(e) => handleLinkClick(e, '/editor')}
              >
                {t.continueWithoutLogin}
              </a>
            </div>
          </section>
        ) : (
          <section className="saas-cloud-section" aria-labelledby="cloud-projects-heading">
            <div className="saas-section-head-split">
              <h2 id="cloud-projects-heading">{t.cloudHeading}</h2>
              <div className="saas-cloud-toolbar">
                <button
                  type="button"
                  className="saas-btn-outline saas-btn-sm"
                  onClick={fetchProjects}
                  disabled={loading}
                >
                  {loading ? t.loading : t.refreshList}
                </button>
                <button
                  type="button"
                  className="saas-btn-outline saas-btn-sm"
                  onClick={onSignOut}
                >
                  {t.signOut}
                </button>
              </div>
            </div>

            {loading && projects.length === 0 ? (
              <div className="saas-empty-state" role="status">
                <p>{t.loadingCloud}</p>
              </div>
            ) : projects.length === 0 ? (
              <div className="saas-empty-state">
                <h3>{t.emptyCloudHeading}</h3>
                <p>{t.emptyCloudDesc}</p>
                <a
                  href="/editor"
                  className="saas-btn-primary"
                  onClick={(e) => handleLinkClick(e, '/editor')}
                >
                  {t.createFirstProject}
                </a>
              </div>
            ) : (
              <div className="saas-projects-grid">
                {projects.map((rec) => {
                  const isActive = rec.id === activeCloudProjectId;
                  const tplName =
                    MOTION_TEMPLATES.find((tpl) => tpl.id === rec.settings?.templateId)?.name ||
                    rec.settings?.preset ||
                    'Custom';
                  return (
                    <article
                      key={rec.id}
                      className={`saas-project-card ${isActive ? 'is-active' : ''}`}
                    >
                      <div className="saas-card-meta-row">
                        <span className="saas-spec-tag">
                          {rec.settings?.aspectRatio || '9:16'} · {tplName}
                        </span>
                        {isActive && <span className="saas-active-pill">{t.activeBadge}</span>}
                      </div>

                      <h3>{rec.title || t.untitled}</h3>
                      <p className="saas-project-artist">
                        {rec.artist || t.noArtist} · {rec.lyrics?.length ?? 0} {t.linesUnit}
                      </p>

                      <div className="saas-project-meta">
                        <span>{rec.audio_name ? `Audio: ${rec.audio_name}` : t.noCloudAudio}</span>
                        <span>
                          {t.updatedPrefix} {formatUpdatedAt(rec.updated_at, lang)}
                        </span>
                      </div>

                      <div className="saas-card-btn-row">
                        <button
                          type="button"
                          className="saas-btn-primary saas-btn-sm"
                          disabled={isBusy || deletingId === rec.id}
                          onClick={() => onOpenCloudProject(rec)}
                        >
                          {t.openInStudio}
                        </button>
                        <button
                          type="button"
                          className="saas-btn-outline saas-btn-sm saas-btn-danger"
                          disabled={isBusy || deletingId === rec.id}
                          onClick={() => handleDelete(rec)}
                        >
                          {deletingId === rec.id ? t.deleting : t.delete}
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
