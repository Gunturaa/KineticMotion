import React, { useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { MOTION_TEMPLATES } from '../../templates';
import type { CameraFollowMode, MotionTemplate } from '../../types';
import { BrandLogo } from '../BrandLogo';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import { SaasRoute, TemplatePreviewCanvas } from './TemplatePreviewCanvas';

interface LandingPageProps {
  theme: SaasTheme;
  user: User | null;
  hasLocalProject: boolean;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onUseTemplate: (tpl: MotionTemplate) => void;
}

const SHOWCASE_IDS = [
  'codin-red-macro',
  'malfurra-autocomplete',
  'codin-sketch-code',
  'spotify-camera-lyrics',
  'openmotion-echo-stack',
  'openmotion-neon-outline',
];

const WORKFLOW_LEDGER = [
  {
    index: '01',
    heading: 'Potong reff dan sinkronisasi lirik per kata',
    detail:
      'Masukkan MP3 atau WAV, geser handle IN/OUT di waveform untuk ambil potongan 15 sampai 30 detik, lalu isi timestamp lewat pencarian LRCLIB atau AI Transcribe per kata.',
    actionLabel: 'Buka editor audio',
    target: '/editor' as SaasRoute,
  },
  {
    index: '02',
    heading: 'Ganti background dan atur komposisi langsung di kanvas',
    detail:
      'Semua 27 template menerima background Video, GIF animasi, PNG, atau JPG. Geser, zoom, putar, dan crop layer langsung lewat gizmo visual serta atur durasi tampil tiap aset di timeline.',
    actionLabel: 'Lihat 27 template',
    target: '/templates' as SaasRoute,
  },
  {
    index: '03',
    heading: 'Render 1080p60 bersih dan simpan proyek lintas perangkat',
    detail:
      'Export langsung ke MP4 H.264, MOV, atau MOV Alpha transparan tanpa watermark paksa. Simpan proyek beserta file audio ke cloud kapan pun kamu ingin lanjut di perangkat lain.',
    actionLabel: 'Kelola di dashboard',
    target: '/dashboard' as SaasRoute,
  },
];

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  theme,
  user,
  hasLocalProject,
  onNavigate,
  onToggleTheme,
  onOpenAuth,
  onUseTemplate,
}) => {
  const showcaseTemplates = useMemo(() => {
    const picked = SHOWCASE_IDS.map((id) => MOTION_TEMPLATES.find((t) => t.id === id)).filter(
      (t): t is MotionTemplate => Boolean(t)
    );
    return picked.length > 0 ? picked : MOTION_TEMPLATES.slice(0, 6);
  }, []);

  const [heroTemplateId, setHeroTemplateId] = useState<string>(showcaseTemplates[0]?.id ?? '');
  const [heroCameraMode, setHeroCameraMode] = useState<CameraFollowMode>('word');
  const [heroPlaying, setHeroPlaying] = useState<boolean>(() => !prefersReducedMotion());
  const [liveCardId, setLiveCardId] = useState<string | null>(null);

  const activeHeroTemplate = useMemo(
    () => showcaseTemplates.find((t) => t.id === heroTemplateId) ?? showcaseTemplates[0],
    [heroTemplateId, showcaseTemplates]
  );

  const flagshipTemplate = showcaseTemplates[0];
  const secondaryTemplates = showcaseTemplates.slice(1, 5);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: SaasRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <div className="saas-page-shell" data-theme={theme}>
      <SaasNavbar
        currentRoute="/"
        theme={theme}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main">
        {/* BAND 1: ASYMMETRIC EDITORIAL HERO */}
        <section className="saas-hero" aria-labelledby="hero-heading">
          <div className="saas-hero-copy">
            <h1 id="hero-heading" className="saas-hero-title">
              Ubah lirik dan kode jadi video kinetik siap tayang.
            </h1>

            <p className="saas-hero-desc">
              Studio web gratis tanpa watermark untuk membuat video lirik 9:16 dan 16:9. Pilih
              dari {MOTION_TEMPLATES.length} template coding maupun tipografi, nyalakan kamera
              mengikuti vokal per kata, pasang background video atau GIF animasi, lalu export
              1080p60 langsung dari browser.
            </p>

            <div className="saas-hero-actions">
              <a
                href="/editor"
                className="saas-btn-primary saas-btn-lg"
                onClick={(e) => handleLinkClick(e, '/editor')}
              >
                Buka Studio Editor
              </a>
              <a
                href="/templates"
                className="saas-btn-outline saas-btn-lg"
                onClick={(e) => handleLinkClick(e, '/templates')}
              >
                Lihat {MOTION_TEMPLATES.length} Template
              </a>
            </div>

            {hasLocalProject && (
              <p className="saas-resume-row">
                <span>Draf lokal terakhir tersimpan di browser ini.</span>{' '}
                <a
                  href="/editor"
                  className="saas-text-link"
                  onClick={(e) => handleLinkClick(e, '/editor')}
                >
                  Lanjutkan proyek terakhir
                </a>
              </p>
            )}

            <dl className="saas-facts-strip">
              <div>
                <dt>Preset aktif</dt>
                <dd>{MOTION_TEMPLATES.length} template</dd>
              </div>
              <div>
                <dt>Format output</dt>
                <dd>1080p60 MP4 / MOV</dd>
              </div>
              <div>
                <dt>Akses fitur</dt>
                <dd>Gratis tanpa watermark</dd>
              </div>
            </dl>
          </div>

          {activeHeroTemplate && (
            <div className="saas-hero-preview" aria-label="Pratinjau langsung template">
              <div className="saas-preview-topbar">
                <div className="saas-preview-meta">
                  <span className="saas-spec-tag">{activeHeroTemplate.tag}</span>
                  <span className="saas-preview-name">{activeHeroTemplate.name}</span>
                </div>

                <div className="saas-preview-controls">
                  <div className="saas-seg-group" role="group" aria-label="Mode kamera pratinjau">
                    <button
                      type="button"
                      className={heroCameraMode === 'line' ? 'is-active' : ''}
                      aria-pressed={heroCameraMode === 'line'}
                      onClick={() => setHeroCameraMode('line')}
                    >
                      Kalimat
                    </button>
                    <button
                      type="button"
                      className={heroCameraMode === 'word' ? 'is-active' : ''}
                      aria-pressed={heroCameraMode === 'word'}
                      onClick={() => setHeroCameraMode('word')}
                    >
                      Per Kata
                    </button>
                  </div>

                  <button
                    type="button"
                    className="saas-pause-btn"
                    aria-pressed={!heroPlaying}
                    onClick={() => setHeroPlaying((p) => !p)}
                  >
                    {heroPlaying ? 'Jeda' : 'Putar'}
                  </button>
                </div>
              </div>

              <div className="saas-preview-stage">
                <TemplatePreviewCanvas
                  template={activeHeroTemplate}
                  animate={heroPlaying}
                  cameraMode={heroCameraMode}
                  className="saas-hero-canvas"
                />
              </div>

              <div className="saas-preview-switcher" role="tablist" aria-label="Pilih template demo">
                {showcaseTemplates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    role="tab"
                    aria-selected={tpl.id === activeHeroTemplate.id}
                    className={`saas-switch-chip ${tpl.id === activeHeroTemplate.id ? 'is-active' : ''}`}
                    onClick={() => setHeroTemplateId(tpl.id)}
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>

              <div className="saas-preview-footer">
                <span className="saas-mono-spec">
                  {activeHeroTemplate.aspectRatio} · {activeHeroTemplate.bpm} BPM ·{' '}
                  {heroPlaying ? 'Sedang berputar' : 'Dijeda'}
                </span>
                <button
                  type="button"
                  className="saas-btn-primary saas-btn-sm"
                  onClick={() => onUseTemplate(activeHeroTemplate)}
                >
                  Edit Template Ini
                </button>
              </div>
            </div>
          )}
        </section>

        {/* BAND 2: EDITORIAL WORKFLOW LEDGER (FULL-WIDTH HAIRLINE ROWS — RHYTHM 3) */}
        <section className="saas-ledger-section" aria-labelledby="ledger-heading">
          <div className="saas-ledger-intro">
            <h2 id="ledger-heading">
              Dirancang seperti meja editing, bukan halaman brosur.
            </h2>
            <p>
              Setiap kontrol yang dibutuhkan untuk merapikan lirik, mengganti latar, dan merender
              klip tersedia di satu layar studio tanpa instalasi aplikasi tambahan.
            </p>
          </div>

          <ol className="saas-ledger-list">
            {WORKFLOW_LEDGER.map((row) => (
              <li key={row.index} className="saas-ledger-row">
                <div className="saas-ledger-title-col">
                  <span className="saas-ledger-index">{row.index}</span>
                  <h3>{row.heading}</h3>
                </div>
                <p className="saas-ledger-detail">{row.detail}</p>
                <div className="saas-ledger-action">
                  <a
                    href={row.target}
                    className="saas-text-link"
                    onClick={(e) => handleLinkClick(e, row.target)}
                  >
                    {row.actionLabel}
                  </a>
                </div>
              </li>
            ))}
          </ol>
        </section>

        {/* BAND 3: ASYMMETRIC TEMPLATE SHOWCASE (1 FLAGSHIP + 4 COMPACT REELS) */}
        <section className="saas-showcase-section" aria-labelledby="showcase-heading">
          <div className="saas-section-head-split">
            <div>
              <h2 id="showcase-heading">
                Pilihan template langsung jalan di kanvas.
              </h2>
              <p>
                Nyalakan pratinjau pada kartu mana saja atau buka langsung ke editor untuk
                mengganti lirik, warna, dan background.
              </p>
            </div>
            <a
              href="/templates"
              className="saas-btn-outline"
              onClick={(e) => handleLinkClick(e, '/templates')}
            >
              Buka galeri {MOTION_TEMPLATES.length} template
            </a>
          </div>

          <div className="saas-asymmetric-grid">
            {flagshipTemplate && (
              <article
                className="saas-flagship-card"
                onMouseEnter={() => setLiveCardId(flagshipTemplate.id)}
                onMouseLeave={() =>
                  setLiveCardId((cur) => (cur === flagshipTemplate.id ? null : cur))
                }
              >
                <div className="saas-flagship-stage">
                  <TemplatePreviewCanvas
                    template={flagshipTemplate}
                    animate={liveCardId === flagshipTemplate.id}
                    cameraMode="word"
                    className="saas-tpl-canvas"
                  />
                  <span className="saas-thumb-ratio">{flagshipTemplate.aspectRatio}</span>
                </div>

                <div className="saas-flagship-body">
                  <div className="saas-card-meta-row">
                    <span className="saas-spec-tag">{flagshipTemplate.tag}</span>
                    <span className="saas-mono-spec">{flagshipTemplate.bpm} BPM</span>
                  </div>
                  <h3>{flagshipTemplate.name}</h3>
                  <p>{flagshipTemplate.description}</p>
                  <div className="saas-card-btn-row">
                    <button
                      type="button"
                      className="saas-btn-primary"
                      onClick={() => onUseTemplate(flagshipTemplate)}
                    >
                      Pakai di Studio
                    </button>
                    <button
                      type="button"
                      className="saas-btn-outline"
                      aria-pressed={liveCardId === flagshipTemplate.id}
                      onClick={() =>
                        setLiveCardId((cur) =>
                          cur === flagshipTemplate.id ? null : flagshipTemplate.id
                        )
                      }
                    >
                      {liveCardId === flagshipTemplate.id ? 'Jeda Preview' : 'Putar Preview'}
                    </button>
                  </div>
                </div>
              </article>
            )}

            <div className="saas-secondary-grid">
              {secondaryTemplates.map((tpl) => {
                const isLive = liveCardId === tpl.id;
                return (
                  <article
                    key={tpl.id}
                    className={`saas-reel-card ${isLive ? 'is-live' : ''}`}
                    onMouseEnter={() => setLiveCardId(tpl.id)}
                    onMouseLeave={() => setLiveCardId((cur) => (cur === tpl.id ? null : cur))}
                  >
                    <div className="saas-reel-thumb">
                      <TemplatePreviewCanvas
                        template={tpl}
                        animate={isLive}
                        cameraMode="word"
                        className="saas-tpl-canvas"
                      />
                      <span className="saas-thumb-ratio">{tpl.aspectRatio}</span>
                    </div>

                    <div className="saas-reel-body">
                      <div className="saas-card-meta-row">
                        <span className="saas-spec-tag">{tpl.tag}</span>
                        <span className="saas-mono-spec">
                          {tpl.category === 'coding' ? 'Coding' : 'Kinetic'}
                        </span>
                      </div>
                      <h3>{tpl.name}</h3>
                      <p>{tpl.description}</p>
                      <div className="saas-card-btn-row">
                        <button
                          type="button"
                          className="saas-btn-primary saas-btn-sm"
                          onClick={() => onUseTemplate(tpl)}
                        >
                          Pakai
                        </button>
                        <button
                          type="button"
                          className="saas-btn-outline saas-btn-sm"
                          aria-pressed={isLive}
                          onClick={() => setLiveCardId((cur) => (cur === tpl.id ? null : tpl.id))}
                        >
                          {isLive ? 'Jeda' : 'Preview'}
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        {/* BAND 4: EDITORIAL CLOSING STRIP */}
        <section className="saas-closing-strip" aria-labelledby="closing-heading">
          <div className="saas-closing-copy">
            <h2 id="closing-heading">
              Mulai mengedit tanpa daftar akun, atau simpan proyek di cloud gratis.
            </h2>
            <p>
              Seluruh 27 template, pengaturan background video dan GIF, kamera per kata, dan
              export 1080p60 terbuka penuh tanpa batas percobaan.
            </p>
          </div>
          <div className="saas-closing-actions">
            <a
              href="/editor"
              className="saas-btn-primary saas-btn-lg"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              Buka Studio Editor
            </a>
            <button
              type="button"
              className="saas-btn-outline saas-btn-lg"
              onClick={user ? () => onNavigate('/dashboard') : onOpenAuth}
            >
              {user ? 'Buka Dashboard Cloud' : 'Daftar Akun Cloud Gratis'}
            </button>
          </div>
        </section>
      </main>

      <footer className="saas-footer">
        <div className="saas-footer-inner">
          <BrandLogo size={26} showWordmark subtitle="LIRIK STUDIO" />
          <nav className="saas-footer-links" aria-label="Navigasi Footer">
            <a href="/" onClick={(e) => handleLinkClick(e, '/')}>
              Beranda
            </a>
            <a href="/templates" onClick={(e) => handleLinkClick(e, '/templates')}>
              Template
            </a>
            <a href="/dashboard" onClick={(e) => handleLinkClick(e, '/dashboard')}>
              Dashboard
            </a>
            <a href="/editor" onClick={(e) => handleLinkClick(e, '/editor')}>
              Studio
            </a>
            <a href="/privacy" onClick={(e) => handleLinkClick(e, '/privacy')}>
              Privasi
            </a>
            <a href="/terms" onClick={(e) => handleLinkClick(e, '/terms')}>
              Ketentuan
            </a>
          </nav>
          <span className="saas-mono-spec">
            Edisi Gratis Penuh · Tema {theme === 'dark' ? 'Gelap' : 'Terang'}
          </span>
        </div>
      </footer>
    </div>
  );
};
