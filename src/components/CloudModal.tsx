import React, { useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import {
  CloudProjectRecord,
  deleteCloudProject,
  listCloudProjects,
} from '../lib/cloudProjects';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import { trackEvent } from '../lib/analytics';
import { TrashIcon } from './Icons';

interface CloudModalProps {
  open: boolean;
  user: User | null;
  isPasswordRecovery?: boolean;
  activeProjectId: string | null;
  currentTitle: string;
  hasAudio: boolean;
  isBusy: boolean;
  busyMessage: string | null;
  onClose: () => void;
  onClearPasswordRecovery?: () => void;
  onSaveCurrent: (saveAsNew: boolean) => Promise<void>;
  onOpenProject: (record: CloudProjectRecord) => Promise<void>;
  onSignOut: () => Promise<void>;
}

export const CloudModal: React.FC<CloudModalProps> = ({
  open,
  user,
  isPasswordRecovery = false,
  activeProjectId,
  currentTitle,
  hasAudio,
  isBusy,
  busyMessage,
  onClose,
  onClearPasswordRecovery,
  onSaveCurrent,
  onOpenProject,
  onSignOut,
}) => {
  const [authMode, setAuthMode] = useState<'login' | 'signup' | 'forgot'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authInfo, setAuthInfo] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);

  const [projects, setProjects] = useState<CloudProjectRecord[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listError, setListError] = useState<string | null>(null);

  const refreshProjects = async () => {
    if (!user) return;
    setListLoading(true);
    setListError(null);
    try {
      const rows = await listCloudProjects();
      setProjects(rows);
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Gagal memuat daftar proyek.');
    } finally {
      setListLoading(false);
    }
  };

  useEffect(() => {
    if (open && user) {
      refreshProjects();
    }
  }, [open, user]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, isBusy, onClose]);

  if (!open) return null;

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthError(null);
    setAuthInfo(null);
    setAuthLoading(true);

    try {
      if (authMode === 'forgot') {
        const redirectTo =
          typeof window !== 'undefined' ? `${window.location.origin}/dashboard` : undefined;
        const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo });
        if (error) throw error;
        setAuthInfo(
          'Link reset password sudah dikirim ke email kamu. Buka inbox lalu ikuti tautannya untuk membuat password baru.'
        );
      } else if (authMode === 'login') {
        const { error } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (error) throw error;
      } else {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
        });
        if (error) throw error;
        if (!data.session) {
          setAuthInfo('Pendaftaran berhasil! Cek email kamu untuk konfirmasi akun sebelum login.');
        }
      }
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Autentikasi gagal.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleLogin = async () => {
    if (!supabase) return;
    setAuthError(null);
    setAuthInfo(null);
    setAuthLoading(true);
    try {
      trackEvent('google_login_click', typeof window !== 'undefined' ? window.location.pathname : '/');
      const redirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}/dashboard` : undefined;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo,
          queryParams: {
            prompt: 'select_account',
          },
        },
      });
      if (error) throw error;
    } catch (err) {
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Login Google belum aktif di konfigurasi Supabase Auth.'
      );
      setAuthLoading(false);
    }
  };

  const handleUpdateRecoveredPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    setAuthError(null);
    setAuthInfo(null);
    setAuthLoading(true);
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
      setNewPassword('');
      setAuthInfo('Password baru berhasil disimpan! Kamu sudah bisa melanjutkan.');
      onClearPasswordRecovery?.();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Gagal memperbarui password.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSave = async (saveAsNew: boolean) => {
    setListError(null);
    try {
      await onSaveCurrent(saveAsNew);
      await refreshProjects();
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Gagal menyimpan ke cloud.');
    }
  };

  const handleDelete = async (rec: CloudProjectRecord) => {
    setListError(null);
    try {
      await deleteCloudProject(rec);
      setProjects((prev) => prev.filter((p) => p.id !== rec.id));
    } catch (err) {
      setListError(err instanceof Error ? err.message : 'Gagal menghapus proyek.');
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Akun dan Cloud Projects"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>
            {isPasswordRecovery
              ? 'Buat Password Baru'
              : user
                ? 'Cloud Projects (Supabase)'
                : authMode === 'forgot'
                  ? 'Reset Password'
                  : 'Login / Daftar Akun'}
          </h2>
          <button
            type="button"
            className="btn-ghost"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Tutup modal"
          >
            Tutup
          </button>
        </div>

        {!isSupabaseConfigured ? (
          <div className="modal-body">
            <p className="modal-muted">
              Variabel <code>VITE_SUPABASE_URL</code> dan <code>VITE_SUPABASE_PUBLISHABLE_KEY</code> belum diatur.
            </p>
          </div>
        ) : isPasswordRecovery ? (
          <div className="modal-body">
            <form className="field-stack" onSubmit={handleUpdateRecoveredPassword}>
              <div className="field-group">
                <label htmlFor="auth-new-password" className="field-label">
                  Password Baru
                </label>
                <input
                  id="auth-new-password"
                  type="password"
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                />
              </div>

              {authError && (
                <p className="export-error" role="alert">
                  {authError}
                </p>
              )}
              {authInfo && (
                <p className="modal-info" role="status">
                  {authInfo}
                </p>
              )}

              <button type="submit" className="btn-accent" disabled={authLoading}>
                {authLoading ? 'Menyimpan...' : 'Simpan Password Baru'}
              </button>
            </form>
          </div>
        ) : !user ? (
          <div className="modal-body">
            <button
              type="button"
              className="btn-google-oauth"
              onClick={handleGoogleLogin}
              disabled={authLoading}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                />
              </svg>
              <span>{authLoading ? 'Menghubungkan ke Google...' : 'Lanjutkan dengan Google'}</span>
            </button>

            <div className="auth-divider" role="separator">
              <span>atau pakai email</span>
            </div>

            <div className="segmented-control" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'login'}
                className={authMode === 'login' ? 'is-active' : ''}
                onClick={() => {
                  setAuthMode('login');
                  setAuthError(null);
                  setAuthInfo(null);
                }}
              >
                Masuk
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={authMode === 'signup'}
                className={authMode === 'signup' ? 'is-active' : ''}
                onClick={() => {
                  setAuthMode('signup');
                  setAuthError(null);
                  setAuthInfo(null);
                }}
              >
                Daftar Baru
              </button>
            </div>

            <form className="field-stack" onSubmit={handleAuthSubmit}>
              <div className="field-group">
                <label htmlFor="auth-email" className="field-label">Email</label>
                <input
                  id="auth-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                />
              </div>

              {authMode !== 'forgot' && (
                <div className="field-group">
                  <label htmlFor="auth-password" className="field-label">Password</label>
                  <input
                    id="auth-password"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={authMode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 6 karakter"
                  />
                </div>
              )}

              {authError && (
                <p className="export-error" role="alert">
                  {authError}
                </p>
              )}
              {authInfo && (
                <p className="modal-info" role="status">
                  {authInfo}
                </p>
              )}

              <button type="submit" className="btn-accent" disabled={authLoading}>
                {authLoading
                  ? 'Memproses...'
                  : authMode === 'forgot'
                    ? 'Kirim Link Reset Password'
                    : authMode === 'login'
                      ? 'Masuk ke Akun'
                      : 'Buat Akun Baru'}
              </button>

              <button
                type="button"
                className="btn-ghost"
                onClick={() => {
                  setAuthMode(authMode === 'forgot' ? 'login' : 'forgot');
                  setAuthError(null);
                  setAuthInfo(null);
                }}
              >
                {authMode === 'forgot' ? 'Kembali ke Masuk' : 'Lupa password?'}
              </button>
            </form>
          </div>
        ) : (
          <div className="modal-body">
            <div className="account-bar">
              <div>
                <span className="account-label">Masuk sebagai</span>
                <strong className="account-email">{user.email}</strong>
              </div>
              <button type="button" className="btn-ghost" onClick={onSignOut} disabled={isBusy}>
                Keluar
              </button>
            </div>

            <div className="cloud-save-box">
              <div className="cloud-save-info">
                <strong>Proyek aktif: {currentTitle || 'Untitled'}</strong>
                <span>
                  {hasAudio
                    ? 'Audio MP3/WAV + media layer akan ikut disimpan ke Supabase Storage.'
                    : 'Simpan lirik, template, FX & layer ke cloud (upload audio dulu jika ingin menyertakan MP3).'}
                </span>
              </div>
              <div className="cloud-save-actions">
                <button
                  type="button"
                  className="btn-accent"
                  disabled={isBusy}
                  onClick={() => handleSave(false)}
                >
                  {isBusy
                    ? busyMessage || 'Menyimpan...'
                    : activeProjectId
                      ? 'Update Proyek Ini'
                      : 'Simpan ke Cloud'}
                </button>
                {activeProjectId && (
                  <button
                    type="button"
                    className="btn-surface"
                    disabled={isBusy}
                    onClick={() => handleSave(true)}
                  >
                    Simpan Sebagai Baru
                  </button>
                )}
              </div>
            </div>

            {listError && (
              <p className="export-error" role="alert">
                {listError}
              </p>
            )}

            <div className="cloud-list-section">
              <div className="section-head">
                <h2>Daftar Proyek Cloud ({projects.length})</h2>
                <button type="button" className="btn-ghost" onClick={refreshProjects} disabled={listLoading}>
                  Refresh
                </button>
              </div>

              {listLoading ? (
                <p className="modal-muted">Memuat daftar proyek...</p>
              ) : projects.length === 0 ? (
                <div className="empty-state">
                  <p>Belum ada proyek yang tersimpan di akun ini. Klik "Simpan ke Cloud" di atas.</p>
                </div>
              ) : (
                <div className="cloud-project-list">
                  {projects.map((rec) => {
                    const isCurrent = rec.id === activeProjectId;
                    const updated = new Date(rec.updated_at).toLocaleString('id-ID', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    });
                    return (
                      <div key={rec.id} className={`cloud-project-row ${isCurrent ? 'is-current' : ''}`}>
                        <div className="cloud-project-meta">
                          <strong>{rec.title}</strong>
                          <span>
                            {rec.artist || 'Tanpa Artis'} / {rec.audio_name ? `Audio: ${rec.audio_name}` : 'Tanpa Audio'} / {updated}
                          </span>
                        </div>
                        <div className="cloud-project-btns">
                          <button
                            type="button"
                            className="btn-ghost"
                            disabled={isBusy}
                            onClick={async () => {
                              setListError(null);
                              try {
                                await onOpenProject(rec);
                                onClose();
                              } catch (err) {
                                setListError(err instanceof Error ? err.message : 'Gagal membuka proyek.');
                              }
                            }}
                          >
                            Buka
                          </button>
                          <button
                            type="button"
                            className="btn-icon-danger"
                            disabled={isBusy}
                            aria-label={`Hapus proyek ${rec.title}`}
                            onClick={() => handleDelete(rec)}
                          >
                            <TrashIcon size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
