import React, { useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { AppLang, getTemplateDescription, UI_COPY } from '../../lib/i18n';
import { MOTION_TEMPLATES } from '../../templates';
import type { AspectRatioId, MotionTemplate } from '../../types';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import { SaasRoute, TemplatePreviewCanvas } from './TemplatePreviewCanvas';

interface TemplatesPageProps {
  lang: AppLang;
  theme: SaasTheme;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onOpenAuth: () => void;
  onUseTemplate: (tpl: MotionTemplate) => void;
}

type CategoryFilter = 'all' | 'viral' | 'openmotion' | 'coding' | 'kinetic';
type RatioFilter = 'all' | AspectRatioId;

function matchesCategory(tpl: MotionTemplate, cat: CategoryFilter): boolean {
  if (cat === 'all') return true;
  if (cat === 'viral') return tpl.tag.toLowerCase().includes('viral');
  if (cat === 'openmotion') return tpl.tag.toLowerCase().includes('openmotion');
  if (cat === 'coding') return tpl.category === 'coding';
  return tpl.category === 'kinetic';
}

export const TemplatesPage: React.FC<TemplatesPageProps> = ({
  lang,
  theme,
  user,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onOpenAuth,
  onUseTemplate,
}) => {
  const t = UI_COPY[lang].templates;
  const ctaStudio = UI_COPY[lang].landing.ctaStudio;

  const categoryTabs: { id: CategoryFilter; label: string }[] = [
    { id: 'all', label: t.catAll },
    { id: 'viral', label: t.catViral },
    { id: 'openmotion', label: t.catOpenMotion },
    { id: 'coding', label: t.catCoding },
    { id: 'kinetic', label: t.catKinetic },
  ];

  const ratioTabs: { id: RatioFilter; label: string }[] = [
    { id: 'all', label: t.ratioAll },
    { id: '9:16', label: t.ratioReels },
    { id: '16:9', label: t.ratioWide },
  ];

  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [ratio, setRatio] = useState<RatioFilter>('all');
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);

  const filteredTemplates = useMemo(() => {
    const q = query.trim().toLowerCase();
    return MOTION_TEMPLATES.filter((tpl) => {
      if (!matchesCategory(tpl, category)) return false;
      if (ratio !== 'all' && tpl.aspectRatio !== ratio) return false;
      if (!q) return true;
      return (
        tpl.name.toLowerCase().includes(q) ||
        tpl.description.toLowerCase().includes(q) ||
        tpl.tag.toLowerCase().includes(q) ||
        tpl.preset.toLowerCase().includes(q)
      );
    });
  }, [category, query, ratio]);

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: SaasRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <div className="saas-page-shell" data-theme={theme}>
      <SaasNavbar
        currentRoute="/templates"
        lang={lang}
        theme={theme}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-gallery-main">
        <header className="saas-page-header">
          <div>
            <h1>{t.heading(MOTION_TEMPLATES.length)}</h1>
            <p>{t.sub}</p>
          </div>
          <a
            href="/editor"
            className="saas-btn-primary"
            onClick={(e) => handleLinkClick(e, '/editor')}
          >
            {ctaStudio}
          </a>
        </header>

        <section className="saas-filter-bar" aria-label={t.searchLabel}>
          <div className="saas-search-field">
            <label htmlFor="tpl-search-input" className="saas-field-label">
              {t.searchLabel}
            </label>
            <input
              id="tpl-search-input"
              type="search"
              className="saas-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
            />
          </div>

          <div className="saas-filter-groups">
            <div className="saas-chip-row" role="group" aria-label="Category filter">
              {categoryTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={category === tab.id}
                  className={`saas-filter-chip ${category === tab.id ? 'is-active' : ''}`}
                  onClick={() => setCategory(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="saas-chip-row" role="group" aria-label="Aspect ratio filter">
              {ratioTabs.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={ratio === tab.id}
                  className={`saas-filter-chip ${ratio === tab.id ? 'is-active' : ''}`}
                  onClick={() => setRatio(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <div className="saas-gallery-count" role="status" aria-live="polite">
          <span>{t.showing(filteredTemplates.length, MOTION_TEMPLATES.length)}</span>
          {(query || category !== 'all' || ratio !== 'all') && (
            <button
              type="button"
              className="saas-text-link"
              onClick={() => {
                setQuery('');
                setCategory('all');
                setRatio('all');
              }}
            >
              {t.resetFilter}
            </button>
          )}
        </div>

        {filteredTemplates.length === 0 ? (
          <div className="saas-empty-state">
            <h2>{t.emptyHeading}</h2>
            <p>{t.emptyDesc(query || category, MOTION_TEMPLATES.length)}</p>
            <button
              type="button"
              className="saas-btn-outline"
              onClick={() => {
                setQuery('');
                setCategory('all');
                setRatio('all');
              }}
            >
              {t.showAll}
            </button>
          </div>
        ) : (
          <div className="saas-gallery-grid">
            {filteredTemplates.map((tpl) => {
              const isLive = activePreviewId === tpl.id;
              return (
                <article
                  key={tpl.id}
                  className={`saas-reel-card ${isLive ? 'is-live' : ''}`}
                  onMouseEnter={() => setActivePreviewId(tpl.id)}
                  onMouseLeave={() => setActivePreviewId((cur) => (cur === tpl.id ? null : cur))}
                >
                  <div className="saas-reel-thumb">
                    <TemplatePreviewCanvas
                      template={tpl}
                      animate={isLive}
                      cameraMode="word"
                      className="saas-tpl-canvas"
                    />
                    <span className="saas-thumb-ratio">{tpl.aspectRatio}</span>
                    {isLive && <span className="saas-thumb-live">{t.liveBadge}</span>}
                  </div>

                  <div className="saas-reel-body">
                    <div className="saas-card-meta-row">
                      <span className="saas-spec-tag">{tpl.tag}</span>
                      <span className="saas-mono-spec">
                        {tpl.category === 'coding' ? 'Coding' : 'Kinetic'} · {tpl.bpm} BPM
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
                        {t.useTemplate}
                      </button>
                      <button
                        type="button"
                        className="saas-btn-outline saas-btn-sm"
                        aria-pressed={isLive}
                        onClick={() =>
                          setActivePreviewId((cur) => (cur === tpl.id ? null : tpl.id))
                        }
                      >
                        {isLive ? t.pause : t.preview}
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
};
