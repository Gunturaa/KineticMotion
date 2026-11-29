import React, { useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AppLang, getTemplateDescription, UI_COPY } from '../../lib/i18n';
import { MOTION_TEMPLATES } from '../../templates';
import type { CameraFollowMode, MotionTemplate } from '../../types';
import { BrandLogo } from '../BrandLogo';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import { SaasRoute, TemplatePreviewCanvas } from './TemplatePreviewCanvas';

interface LandingPageProps {
  theme: SaasTheme;
  lang: AppLang;
  user: User | null;
  hasLocalProject: boolean;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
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

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export const LandingPage: React.FC<LandingPageProps> = ({
  theme,
  lang,
  user,
  hasLocalProject,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onOpenAuth,
  onUseTemplate,
}) => {
  const t = UI_COPY[lang].landing;
  const nav = UI_COPY[lang].nav;

  const showcaseTemplates = useMemo(() => {
    const picked = SHOWCASE_IDS.map((id) => MOTION_TEMPLATES.find((tpl) => tpl.id === id)).filter(
      (tpl): tpl is MotionTemplate => Boolean(tpl)
    );
    return picked.length > 0 ? picked : MOTION_TEMPLATES.slice(0, 6);
  }, []);

  const [heroTemplateId, setHeroTemplateId] = useState<string>(showcaseTemplates[0]?.id ?? '');
  const [heroCameraMode, setHeroCameraMode] = useState<CameraFollowMode>('word');
  const [heroPlaying, setHeroPlaying] = useState<boolean>(() => !prefersReducedMotion());
  const [liveCardId, setLiveCardId] = useState<string | null>(null);

  const activeHeroTemplate = useMemo(
    () => showcaseTemplates.find((tpl) => tpl.id === heroTemplateId) ?? showcaseTemplates[0],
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
        lang={lang}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main">
        {/* BAND 1: ASYMMETRIC EDITORIAL HERO */}
        <section className="saas-hero" aria-labelledby="hero-heading">
          <div className="saas-hero-copy">
            <h1 id="hero-heading" className="saas-hero-title">
              {t.heroTitle}
            </h1>

            <p className="saas-hero-desc">{t.heroDesc(MOTION_TEMPLATES.length)}</p>

            <div className="saas-hero-actions">
              <a
                href="/editor"
                className="saas-btn-primary saas-btn-lg"
                onClick={(e) => handleLinkClick(e, '/editor')}
              >
                {t.ctaStudio}
              </a>
              <a
                href="/templates"
                className="saas-btn-outline saas-btn-lg"
                onClick={(e) => handleLinkClick(e, '/templates')}
              >
                {t.ctaTemplates(MOTION_TEMPLATES.length)}
              </a>
              <a
                href="/docs"
                className="saas-btn-outline saas-btn-lg"
                onClick={(e) => handleLinkClick(e, '/docs')}
              >
                {t.ctaDocs}
              </a>
            </div>

            {hasLocalProject && (
              <p className="saas-resume-row">
                <span>{t.resumeText}</span>{' '}
                <a
                  href="/editor"
                  className="saas-text-link"
                  onClick={(e) => handleLinkClick(e, '/editor')}
                >
                  {t.resumeLink}
                </a>
              </p>
            )}

            <dl className="saas-facts-strip">
              <div>
                <dt>{t.factPresetsLabel}</dt>
                <dd>{t.factPresetsVal(MOTION_TEMPLATES.length)}</dd>
              </div>
              <div>
                <dt>{t.factFormatLabel}</dt>
                <dd>{t.factFormatVal}</dd>
              </div>
              <div>
                <dt>{t.factAccessLabel}</dt>
                <dd>{t.factAccessVal}</dd>
              </div>
            </dl>
          </div>

          {activeHeroTemplate && (
            <div
              className="saas-hero-preview"
              aria-label={lang === 'id' ? 'Pratinjau langsung template' : 'Live template preview'}
            >
              <div className="saas-preview-topbar">
                <div className="saas-preview-meta">
                  <span className="saas-spec-tag">{activeHeroTemplate.tag}</span>
                  <span className="saas-preview-name">{activeHeroTemplate.name}</span>
                </div>

                <div className="saas-preview-controls">
                  <div
                    className="saas-seg-group"
                    role="group"
                    aria-label={lang === 'id' ? 'Mode kamera pratinjau' : 'Preview camera mode'}
                  >
                    <button
                      type="button"
                      className={heroCameraMode === 'line' ? 'is-active' : ''}
                      aria-pressed={heroCameraMode === 'line'}
                      onClick={() => setHeroCameraMode('line')}
                    >
                      {t.camLine}
                    </button>
                    <button
                      type="button"
                      className={heroCameraMode === 'word' ? 'is-active' : ''}
                      aria-pressed={heroCameraMode === 'word'}
                      onClick={() => setHeroCameraMode('word')}
                    >
                      {t.camWord}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="saas-pause-btn"
                    aria-pressed={!heroPlaying}
                    onClick={() => setHeroPlaying((p) => !p)}
                  >
                    {heroPlaying ? t.pause : t.play}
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

              <div
                className="saas-preview-switcher"
                role="tablist"
                aria-label={lang === 'id' ? 'Pilih template demo' : 'Choose demo template'}
              >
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
                  {heroPlaying ? t.playing : t.paused}
                </span>
                <button
                  type="button"
                  className="saas-btn-primary saas-btn-sm"
                  onClick={() => onUseTemplate(activeHeroTemplate)}
                >
                  {t.editTemplate}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* BAND 2: EDITORIAL WORKFLOW LEDGER (FULL-WIDTH HAIRLINE ROWS, RHYTHM 3) */}
        <section className="saas-ledger-section" aria-labelledby="ledger-heading">
          <div className="saas-ledger-intro">
            <h2 id="ledger-heading">{t.ledgerHeading}</h2>
            <p>{t.ledgerSub}</p>
          </div>

          <ol className="saas-ledger-list">
            {t.ledgerRows.map((row) => (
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
              <h2 id="showcase-heading">{t.showcaseHeading}</h2>
              <p>{t.showcaseSub}</p>
            </div>
            <a
              href="/templates"
              className="saas-btn-outline"
              onClick={(e) => handleLinkClick(e, '/templates')}
            >
              {t.openGallery(MOTION_TEMPLATES.length)}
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
                  <p>{getTemplateDescription(flagshipTemplate.id, flagshipTemplate.description, lang)}</p>
                  <div className="saas-card-btn-row">
                    <button
                      type="button"
                      className="saas-btn-primary"
                      onClick={() => onUseTemplate(flagshipTemplate)}
                    >
                      {t.useInStudio}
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
                      {liveCardId === flagshipTemplate.id ? t.pausePreview : t.playPreview}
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
                      <p>{getTemplateDescription(tpl.id, tpl.description, lang)}</p>
                      <div className="saas-card-btn-row">
                        <button
                          type="button"
                          className="saas-btn-primary saas-btn-sm"
                          onClick={() => onUseTemplate(tpl)}
                        >
                          {t.useShort}
                        </button>
                        <button
                          type="button"
                          className="saas-btn-outline saas-btn-sm"
                          aria-pressed={isLive}
                          onClick={() => setLiveCardId((cur) => (cur === tpl.id ? null : tpl.id))}
                        >
                          {isLive ? t.pause : t.previewShort}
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
            <h2 id="closing-heading">{t.closingHeading}</h2>
            <p>{t.closingSub}</p>
          </div>
          <div className="saas-closing-actions">
            <a
              href="/editor"
              className="saas-btn-primary saas-btn-lg"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              {t.ctaStudio}
            </a>
            <button
              type="button"
              className="saas-btn-outline saas-btn-lg"
              onClick={user ? () => onNavigate('/dashboard') : onOpenAuth}
            >
              {user ? t.openDashboard : t.signUpFree}
            </button>
          </div>
        </section>
      </main>

      <footer className="saas-footer">
        <div className="saas-footer-inner">
          <BrandLogo size={26} showWordmark subtitle="LIRIK STUDIO" />
          <nav className="saas-footer-links" aria-label="Footer">
            <a href="/" onClick={(e) => handleLinkClick(e, '/')}>
              {nav.home}
            </a>
            <a href="/templates" onClick={(e) => handleLinkClick(e, '/templates')}>
              {nav.templatesShort}
            </a>
            <a href="/docs" onClick={(e) => handleLinkClick(e, '/docs')}>
              {nav.docs}
            </a>
            <a href="/dashboard" onClick={(e) => handleLinkClick(e, '/dashboard')}>
              {nav.dashboard}
            </a>
            <a href="/editor" onClick={(e) => handleLinkClick(e, '/editor')}>
              {nav.studioShort}
            </a>
            <a href="/privacy" onClick={(e) => handleLinkClick(e, '/privacy')}>
              {t.privacy}
            </a>
            <a href="/terms" onClick={(e) => handleLinkClick(e, '/terms')}>
              {t.terms}
            </a>
          </nav>
          <span className="saas-mono-spec">
            {t.footerEdition(theme === 'dark' ? nav.themeDark : nav.themeLight)}
          </span>
        </div>
      </footer>
    </div>
  );
};
