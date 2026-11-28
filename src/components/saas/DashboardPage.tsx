import React, { useCallback, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  CloudProjectRecord,
  deleteCloudProject,
  listCloudProjects,
} from '../../lib/cloudProjects';
import { isSupabaseConfigured } from '../../lib/supabase';
import { MOTION_TEMPLATES } from '../../templates';
import { SaasNavbar } from './SaasNavbar';
import type { SaasRoute } from './TemplatePreviewCanvas';

interface DashboardPageProps {
  user: User | null;
  hasLocalProject: boolean;
  localProjectTitle: string;
  activeCloudProjectId: string | null;
  isBusy: boolean;
  busyMessage: string | null;
  onNavigate: (route: SaasRoute) => void;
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
  user,
  hasLocalProject,
  localProjectTitle,
  activeCloudProjectId,
  isBusy,
  busyMessage,
  onNavigate,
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

  return (
    <div className="saas-page-shell">
      <SaasNavbar
        currentRoute="/dashboard"
        user={user}
        onNavigate={onNavigate}
        onOpenAuth={onOpenAuth}
      />

      <main className="saas-main saas-dashboard-main">
        <header className="saas-page-header">
          <div>
            <span className="saas-section-kicker">WORKSPACE · FULL FREE EDITION</span>
            <h1>Dashboard Proyek</h1>
            <p>
              {user
                ? `Masuk sebagai ${user.email}. Simpan proyek, audio MP3, dan media kustom agar bisa dibuka dari perangkat mana saja.`
                : 'Kelola proyek lokal atau login gratis untuk menyinkronkan proyek dan audio ke cloud.'}
            </p>
          </div>
          <div className="saas-header-cta-group">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => onNavigate('/templates')}
            >
              Jelajahi Template
            </button>
            <button
              type="button"
              className="btn-accent"
              onClick={() => onNavigate('/editor')}
            >
              + Proyek Baru
            </button>
          </div>
        </header>

        {/* WORKSPACE SUMMARY STRIP */}
        <section className="saas-stats-strip" aria-label="Ringkasan Workspace">
          <div className="saas-stat-box">
            <span className="saas-stat-label">Paket Aktif</span>
            <strong className="saas-stat-value saas-stat-free">Gratis Penuh · Tanpa Watermark</strong>
          </div>
          <div className="saas-stat-box">
            <span className="saas-stat-label">Template Tersedia</span>
            <strong className="saas-stat-value">{MOTION_TEMPLATES.length} Template</strong>
          </div>
          <div className="saas-stat-box">
            <span className="saas-stat-label">Proyek Cloud</span>
            <strong className="saas-stat-value">
              {user ? `${projects.length} Proyek` : 'Belum Login'}
            </strong>
          </div>
        </section>

        {/* LOCAL AUTOSAVE CARD */}
        {hasLocalProject && (
          <section className="saas-local-banner">
            <div>
              <span className="saas-section-kicker">DRAF BROWSER LOKAL</span>
              <h2>{localProjectTitle || 'Proyek Terakhir'}</h2>
              <p>Tersimpan otomatis di penyimpanan lokal browser ini. Klik untuk lanjut mengedit.</p>
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => onNavigate('/editor')}
            >
              Lanjutkan di Studio &rarr;
            </button>
          </section>
        )}

        {isBusy && busyMessage && (
          <div className="saas-status-banner" role="status">
            {busyMessage}
          </div>
        )}

        {errorMsg && (
          <div className="saas-error-banner" role="alert">
            <span>{errorMsg}</span>
            <button type="button" className="btn-ghost" onClick={fetchProjects}>
              Coba Lagi
            </button>
          </div>
        )}

        {/* CLOUD SECTION */}
        {!user ? (
          <section className="saas-guest-card">
            <div className="saas-guest-copy">
              <span className="saas-section-kicker">CLOUD SYNC OPSIONAL</span>
              <h2>Login Gratis untuk Simpan Proyek di Cloud</h2>
              <p>
                Tanpa login pun kamu sudah bisa memakai seluruh {MOTION_TEMPLATES.length} template
                dan export 1080p60. Login hanya diperlukan jika ingin menyimpan proyek, file audio
                MP3, dan AI Transcribe lintas perangkat.
              </p>
            </div>
            <div className="saas-guest-actions">
              <button type="button" className="btn-accent saas-btn-lg" onClick={onOpenAuth}>
                Masuk / Daftar Gratis
              </button>
              <button
                type="button"
                className="btn-ghost saas-btn-lg"
                onClick={() => onNavigate('/editor')}
              >
                Buka Studio Tanpa Login
              </button>
            </div>
          </section>
        ) : (
          <section className="saas-cloud-section" aria-labelledby="cloud-projects-heading">
            <div className="saas-section-head saas-section-head-row">
              <div>
                <h2 id="cloud-projects-heading">Proyek Cloud Kamu</h2>
              </div>
              <div className="saas-cloud-toolbar">
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={fetchProjects}
                  disabled={loading}
                >
                  {loading ? 'Memuat...' : 'Refresh'}
                </button>
                <button type="button" className="btn-ghost" onClick={onSignOut}>
                  Keluar
                </button>
              </div>
            </div>

            {loading && projects.length === 0 ? (
              <div className="saas-empty-state">
                <p>Memuat daftar proyek cloud...</p>
              </div>
            ) : projects.length === 0 ? (
              <div className="saas-empty-state">
                <h3>Belum ada proyek di cloud</h3>
                <p>
                  Buka Studio, buat video lirik kamu, lalu klik tombol <strong>Cloud</strong> di
                  pojok kanan atas untuk menyimpannya ke sini.
                </p>
                <button
                  type="button"
                  className="btn-accent"
                  onClick={() => onNavigate('/editor')}
                >
                  Buat Proyek Pertama
                </button>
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
                      <div className="saas-project-top">
                        <span className="saas-tpl-tag">
                          {rec.settings?.aspectRatio || '9:16'} · {tplName}
                        </span>
                        {isActive && <span className="saas-active-pill">Aktif</span>}
                      </div>

                      <h3>{rec.title || 'Untitled Project'}</h3>
                      <p className="saas-project-artist">
                        {rec.artist || 'Tanpa nama artis'} · {rec.lyrics?.length ?? 0} baris lirik
                      </p>

                      <div className="saas-project-meta">
                        <span>{rec.audio_name ? `Audio: ${rec.audio_name}` : 'Tanpa audio cloud'}</span>
                        <span>Diubah {formatUpdatedAt(rec.updated_at)}</span>
                      </div>

                      <div className="saas-project-actions">
                        <button
                          type="button"
                          className="btn-accent"
                          disabled={isBusy || deletingId === rec.id}
                          onClick={() => onOpenCloudProject(rec)}
                        >
                          Buka di Studio
                        </button>
                        <button
                          type="button"
                          className="btn-ghost saas-btn-danger-ghost"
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
