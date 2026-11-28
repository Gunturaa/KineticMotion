import React, { useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { MOTION_TEMPLATES } from '../../templates';
import type { CameraFollowMode, MotionTemplate } from '../../types';
import { SaasNavbar } from './SaasNavbar';
import { SaasRoute, TemplatePreviewCanvas } from './TemplatePreviewCanvas';

interface LandingPageProps {
  user: User | null;
  hasLocalProject: boolean;
  onNavigate: (route: SaasRoute) => void;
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

const WORKFLOW_STEPS = [
  {
    num: '01',
    title: 'Upload Audio & Potong Reff',
    desc: 'Masukkan MP3 atau WAV, lalu geser handle IN/OUT di waveform untuk ambil potongan 15 sampai 30 detik yang paling pas.',
  },
  {
    num: '02',
    title: 'Auto Lirik & Pilih Template',
    desc: 'Cari lirik tersinkronisasi dari LRCLIB, pakai AI Transcribe untuk timestamp per kata, lalu pilih satu dari 27 template siap pakai.',
  },
  {
    num: '03',
    title: 'Atur Visual & Export 1080p60',
    desc: 'Ganti background dengan Video, GIF, atau Foto, atur zoom/crop langsung di canvas, lalu render ke MP4 atau MOV Alpha tanpa watermark.',
  },
];

const CAPABILITIES = [
  {
    kicker: '27 TEMPLATE',
    title: 'Coding, macOS, Viral Ref & OpenMotion',
    desc: 'Dari tampilan editor kode macro, autocomplete reflection, vektor sketsa, hingga kinetic typography dan dither 1-bit.',
  },
  {
    kicker: 'KONTROL VISUAL',
    title: 'Drag, Zoom, Rotate & Crop di Canvas',
    desc: 'Geser layer langsung dengan magnetic center snap, crop rasio 1:1 sampai 9:16, dan atur durasi tampil tiap GIF atau video di timeline.',
  },
  {
    kicker: 'CUSTOM BACKGROUND',
    title: 'Video, GIF Animasi, PNG & JPG Universal',
    desc: 'Semua 27 template mendukung ganti latar belakang kustom lengkap dengan kontrol blur, gelap/dim, speed, dan beat zoom.',
  },
  {
    kicker: 'EXPORT BERSIH',
    title: '1080p 60fps MP4, MOV & MOV Alpha',
    desc: 'Render langsung dari browser tanpa watermark paksa. Siap masuk ke CapCut, TikTok, Instagram Reels, atau YouTube Shorts.',
  },
];

export const LandingPage: React.FC<LandingPageProps> = ({
  user,
  hasLocalProject,
  onNavigate,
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
  const [hoveredCardId, setHoveredCardId] = useState<string | null>(null);

  const activeHeroTemplate = useMemo(
    () => showcaseTemplates.find((t) => t.id === heroTemplateId) ?? showcaseTemplates[0],
    [heroTemplateId, showcaseTemplates]
  );

  return (
    <div className="saas-page-shell">
      <SaasNavbar
        currentRoute="/"
        user={user}
        onNavigate={onNavigate}
        onOpenAuth={onOpenAuth}
      />

      <main className="saas-main">
        {/* HERO SECTION */}
        <section className="saas-hero">
          <div className="saas-hero-copy">
            <div className="saas-kicker-pill">
              <span className="saas-kicker-dot" aria-hidden="true" />
              <span>100% GRATIS · TANPA WATERMARK · LANGSUNG DI BROWSER</span>
            </div>

            <h1 className="saas-hero-title">
              Buat Video Lirik &amp; Motion Coding untuk Reels dalam Hitungan Menit.
            </h1>

            <p className="saas-hero-desc">
              Studio video lirik kinetik berbasis web dengan 27 template siap pakai, kamera
              mengikuti vokal per kata, dukungan background video atau GIF animasi, dan export
              1080p60 MP4 tanpa kunci berbayar.
            </p>

            <div className="saas-hero-actions">
              <button
                type="button"
                className="btn-accent saas-btn-lg"
                onClick={() => onNavigate('/editor')}
              >
                Mulai di Studio
              </button>
              <button
                type="button"
                className="btn-ghost saas-btn-lg"
                onClick={() => onNavigate('/templates')}
              >
                Jelajahi {MOTION_TEMPLATES.length} Template
              </button>
            </div>

            {hasLocalProject && (
              <div className="saas-resume-row">
                <span className="saas-resume-label">Ada draf tersimpan otomatis di browser ini.</span>
                <button
                  type="button"
                  className="saas-inline-link"
                  onClick={() => onNavigate('/editor')}
                >
                  Lanjutkan Proyek Terakhir &rarr;
                </button>
              </div>
            )}

            <dl className="saas-facts-strip">
              <div>
                <dt>Template Aktif</dt>
                <dd>{MOTION_TEMPLATES.length} Preset</dd>
              </div>
              <div>
                <dt>Output Video</dt>
                <dd>1080p 60fps</dd>
              </div>
              <div>
                <dt>Biaya &amp; Watermark</dt>
                <dd>Gratis Penuh</dd>
              </div>
            </dl>
          </div>

          {/* LIVE INTERACTIVE CANVAS PREVIEW */}
          {activeHeroTemplate && (
            <div className="saas-hero-preview">
              <div className="saas-preview-topbar">
                <div className="saas-preview-meta">
                  <span className="saas-preview-badge">{activeHeroTemplate.tag}</span>
                  <span className="saas-preview-name">{activeHeroTemplate.name}</span>
                </div>
                <div className="saas-preview-cam-toggle" role="group" aria-label="Mode Kamera Preview">
                  <button
                    type="button"
                    className={heroCameraMode === 'line' ? 'is-active' : ''}
                    onClick={() => setHeroCameraMode('line')}
                  >
                    Kalimat
                  </button>
                  <button
                    type="button"
                    className={heroCameraMode === 'word' ? 'is-active' : ''}
                    onClick={() => setHeroCameraMode('word')}
                  >
                    Per Kata
                  </button>
                </div>
              </div>

              <div className="saas-preview-stage">
                <TemplatePreviewCanvas
                  template={activeHeroTemplate}
                  animate={true}
                  cameraMode={heroCameraMode}
                  className="saas-hero-canvas"
                />
              </div>

              <div className="saas-preview-switcher" role="tablist" aria-label="Pilih Template Demo">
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
                <span className="saas-preview-ratio">{activeHeroTemplate.aspectRatio} · Live Canvas</span>
                <button
                  type="button"
                  className="btn-accent saas-edit-tpl-btn"
                  onClick={() => onUseTemplate(activeHeroTemplate)}
                >
                  Edit Template Ini
                </button>
              </div>
            </div>
          )}
        </section>

        {/* 3-STEP WORKFLOW */}
        <section className="saas-section" aria-labelledby="workflow-heading">
          <div className="saas-section-head">
            <span className="saas-section-kicker">ALUR KERJA</span>
            <h2 id="workflow-heading">Dari file MP3 sampai video jadi dalam 3 langkah.</h2>
          </div>

          <div className="saas-steps-grid">
            {WORKFLOW_STEPS.map((step) => (
              <article key={step.num} className="saas-step-card">
                <span className="saas-step-num">{step.num}</span>
                <h3>{step.title}</h3>
                <p>{step.desc}</p>
              </article>
            ))}
          </div>
        </section>

        {/* FEATURED 6 TEMPLATES */}
        <section className="saas-section" aria-labelledby="featured-heading">
          <div className="saas-section-head saas-section-head-row">
            <div>
              <span className="saas-section-kicker">PILIHAN TEMPLATE</span>
              <h2 id="featured-heading">Arahkan kursor untuk preview gerak langsung.</h2>
            </div>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => onNavigate('/templates')}
            >
              Lihat Semua {MOTION_TEMPLATES.length} Template &rarr;
            </button>
          </div>

          <div className="saas-tpl-grid">
            {showcaseTemplates.map((tpl) => {
              const isHovered = hoveredCardId === tpl.id;
              return (
                <article
                  key={tpl.id}
                  className="saas-tpl-card"
                  onMouseEnter={() => setHoveredCardId(tpl.id)}
                  onMouseLeave={() => setHoveredCardId((cur) => (cur === tpl.id ? null : cur))}
                  onFocus={() => setHoveredCardId(tpl.id)}
                  onBlur={() => setHoveredCardId((cur) => (cur === tpl.id ? null : cur))}
                >
                  <div className="saas-tpl-thumb">
                    <TemplatePreviewCanvas
                      template={tpl}
                      animate={isHovered}
                      cameraMode="word"
                      className="saas-tpl-canvas"
                    />
                    <span className="saas-tpl-ratio-badge">{tpl.aspectRatio}</span>
                    {isHovered && <span className="saas-tpl-live-badge">LIVE</span>}
                  </div>
                  <div className="saas-tpl-body">
                    <div className="saas-tpl-meta">
                      <span className="saas-tpl-tag">{tpl.tag}</span>
                      <span className="saas-tpl-cat">{tpl.category === 'coding' ? 'Coding' : 'Kinetic'}</span>
                    </div>
                    <h3>{tpl.name}</h3>
                    <p>{tpl.description}</p>
                    <button
                      type="button"
                      className="btn-ghost saas-tpl-use-btn"
                      onClick={() => onUseTemplate(tpl)}
                    >
                      Pakai Template
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </section>

        {/* CAPABILITIES BENTO */}
        <section className="saas-section" aria-labelledby="capabilities-heading">
          <div className="saas-section-head">
            <span className="saas-section-kicker">FITUR INTI</span>
            <h2 id="capabilities-heading">Semua fitur studio terbuka penuh sejak hari pertama.</h2>
          </div>

          <div className="saas-bento-grid">
            {CAPABILITIES.map((item) => (
              <article key={item.kicker} className="saas-bento-card">
                <span className="saas-bento-kicker">{item.kicker}</span>
                <h3>{item.title}</h3>
                <p>{item.desc}</p>
              </article>
            ))}
          </div>
        </section>

        {/* FINAL CTA BANNER */}
        <section className="saas-bottom-cta">
          <div>
            <h2>Siap bikin video lirik pertama kamu?</h2>
            <p>
              Buka studio langsung tanpa daftar akun, atau login gratis untuk simpan proyek beserta
              audio dan asset ke cloud.
            </p>
          </div>
          <div className="saas-bottom-cta-actions">
            <button
              type="button"
              className="btn-accent saas-btn-lg"
              onClick={() => onNavigate('/editor')}
            >
              Buka Studio Sekarang
            </button>
            <button
              type="button"
              className="btn-ghost saas-btn-lg"
              onClick={user ? () => onNavigate('/dashboard') : onOpenAuth}
            >
              {user ? 'Buka Dashboard Cloud' : 'Daftar / Login Gratis'}
            </button>
          </div>
        </section>
      </main>

      <footer className="saas-footer">
        <div className="saas-footer-inner">
          <div className="saas-footer-brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>KINETIC // LIRIK STUDIO</span>
          </div>
          <div className="saas-footer-links">
            <button type="button" onClick={() => onNavigate('/')}>
              Beranda
            </button>
            <button type="button" onClick={() => onNavigate('/templates')}>
              Template
            </button>
            <button type="button" onClick={() => onNavigate('/dashboard')}>
              Dashboard
            </button>
            <button type="button" onClick={() => onNavigate('/editor')}>
              Studio
            </button>
          </div>
          <span className="saas-footer-note">Full Free Edition · Tanpa Watermark</span>
        </div>
      </footer>
    </div>
  );
};
