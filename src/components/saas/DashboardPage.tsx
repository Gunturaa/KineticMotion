import React, { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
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
  theme: SaasTheme;
  user: User | null;
  hasLocalProject: boolean;
  localProjectTitle: string;
  activeCloudProjectId: string | null;
  isBusy: boolean;
  busyMessage: string | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onOpenCloudProject: (record: CloudProjectRecord) => Promise<void>;
  onSignOut: () => Promise<void>;
}

function formatUpdatedAt(iso: string): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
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
  theme,
  user,
  hasLocalProject,
  localProjectTitle,
  activeCloudProjectId,
  isBusy,
  busyMessage,
  onNavigate,
  onToggleTheme,
  onOpenAuth,
  onOpenCloudProject,
  onSignOut,
}) => {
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
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memuat daftar proyek cloud.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    fetchProjects();
  }, [fetchProjects]);

  const handleDelete = async (record: CloudProjectRecord) => {
    const confirmed = window.confirm(`Hapus proyek "${record.title}" dari cloud secara permanen?`);
    if (!confirmed) return;
    setDeletingId(record.id);
    setErrorMsg(null);
    try {
      await deleteCloudProject(record);
      setProjects((prev) => prev.filter((p) => p.id !== record.id));
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus proyek.');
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
        theme={theme}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-dashboard-main">
        <header className="saas-page-header">
          <div>
            <h1>
              Ruang kerja <em>proyek</em> kamu.
            </h1>
            <p>
              {user
                ? `Masuk sebagai ${user.email}. Buka ulang proyek yang tersimpan di cloud atau buat kanvas baru.`
                : 'Lanjutkan draf lokal di browser ini atau login gratis untuk menyimpan proyek dan audio ke cloud.'}
            </p>
          </div>
          <div className="saas-header-cta-group">
            <a
              href="/templates"
              className="saas-btn-outline"
              onClick={(e) => handleLinkClick(e, '/templates')}
            >
              Pilih Template
            </a>
            <a
              href="/editor"
              className="saas-btn-primary"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              Buat Proyek Baru
            </a>
          </div>
        </header>

        {/* COMPACT REAL-DATA WORKSPACE BAR */}
        <dl className="saas-workspace-facts" aria-label="Status workspace">
          <div>
            <dt>Akses</dt>
            <dd className="saas-status-free">Gratis penuh, tanpa watermark</dd>
          </div>
          <div>
            <dt>Template siap pakai</dt>
            <dd>{MOTION_TEMPLATES.length} preset</dd>
          </div>
          <div>
            <dt>Penyimpanan cloud</dt>
            <dd>{user ? `${projects.length} proyek tersimpan` : 'Mode lokal (belum login)'}</dd>
          </div>
        </dl>

        {hasLocalProject && (
          <section className="saas-local-banner" aria-labelledby="local-draft-heading">
            <div>
              <span className="saas-mono-spec">Draf otomatis di browser ini</span>
              <h2 id="local-draft-heading">{localProjectTitle || 'Proyek Terakhir'}</h2>
              <p>Perubahan terakhir di studio tersimpan lokal dan siap dilanjutkan kapan saja.</p>
            </div>
            <a
              href="/editor"
              className="saas-btn-outline"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              Lanjutkan di Studio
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
            <span>Terjadi kendala saat mengambil data cloud: {errorMsg}</span>
            <button type="button" className="saas-btn-outline saas-btn-sm" onClick={fetchProjects}>
              Muat Ulang
            </button>
          </div>
        )}

        {!user ? (
          <section className="saas-guest-card" aria-labelledby="guest-cloud-heading">
            <div className="saas-guest-copy">
              <h2 id="guest-cloud-heading">Sinkronisasi Cloud bersifat opsional</h2>
              <p>
                Kamu tetap bisa menggunakan seluruh {MOTION_TEMPLATES.length} template dan export
                1080p60 tanpa login. Buat akun gratis hanya jika kamu ingin menyimpan proyek, file
                audio MP3, serta akses AI Transcribe lintas perangkat.
              </p>
            </div>
            <div className="saas-guest-actions">
              <button type="button" className="saas-btn-primary saas-btn-lg" onClick={onOpenAuth}>
                Masuk atau Daftar Gratis
              </button>
              <a
                href="/editor"
                className="saas-btn-outline saas-btn-lg"
                onClick={(e) => handleLinkClick(e, '/editor')}
              >
                Lanjut ke Studio Tanpa Login
              </a>
            </div>
          </section>
        ) : (
          <section className="saas-cloud-section" aria-labelledby="cloud-projects-heading">
            <div className="saas-section-head-split">
              <h2 id="cloud-projects-heading">Proyek tersimpan di Cloud</h2>
              <div className="saas-cloud-toolbar">
                <button
                  type="button"
                  className="saas-btn-outline saas-btn-sm"
                  onClick={fetchProjects}
                  disabled={loading}
                >
                  {loading ? 'Memuat...' : 'Refresh Daftar'}
                </button>
                <button
                  type="button"
                  className="saas-btn-outline saas-btn-sm"
                  onClick={onSignOut}
                >
                  Keluar Akun
                </button>
              </div>
            </div>

            {loading && projects.length === 0 ? (
              <div className="saas-empty-state" role="status">
                <p>Sedang mengambil daftar proyek cloud dari Supabase...</p>
              </div>
            ) : projects.length === 0 ? (
              <div className="saas-empty-state">
                <h3>Belum ada proyek yang disimpan ke cloud</h3>
                <p>
                  Buka Studio, susun lirik dan template kamu, lalu tekan tombol Cloud di bagian
                  atas studio agar proyek tampil di halaman ini.
                </p>
                <a
                  href="/editor"
                  className="saas-btn-primary"
                  onClick={(e) => handleLinkClick(e, '/editor')}
                >
                  Buat Proyek Pertama
                </a>
              </div>
            ) : (
              <div className="saas-projects-grid">
                {projects.map((rec) => {
                  const isActive = rec.id === activeCloudProjectId;
                  const tplName =
                    MOTION_TEMPLATES.find((t) => t.id === rec.settings?.templateId)?.name ||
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
                        {isActive && <span className="saas-active-pill">Sedang dibuka</span>}
                      </div>

                      <h3>{rec.title || 'Proyek Tanpa Judul'}</h3>
                      <p className="saas-project-artist">
                        {rec.artist || 'Tanpa nama artis'} · {rec.lyrics?.length ?? 0} baris lirik
                      </p>

                      <div className="saas-project-meta">
                        <span>{rec.audio_name ? `Audio: ${rec.audio_name}` : 'Tanpa audio cloud'}</span>
                        <span>Diubah {formatUpdatedAt(rec.updated_at)}</span>
                      </div>

                      <div className="saas-card-btn-row">
                        <button
                          type="button"
                          className="saas-btn-primary saas-btn-sm"
                          disabled={isBusy || deletingId === rec.id}
                          onClick={() => onOpenCloudProject(rec)}
                        >
                          Buka di Studio
                        </button>
                        <button
                          type="button"
                          className="saas-btn-outline saas-btn-sm saas-btn-danger"
                          disabled={isBusy || deletingId === rec.id}
                          onClick={() => handleDelete(rec)}
                        >
                          {deletingId === rec.id ? 'Menghapus...' : 'Hapus'}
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
