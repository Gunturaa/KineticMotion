import React, { useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { MOTION_TEMPLATES } from '../../templates';
import type { AspectRatioId, MotionTemplate } from '../../types';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import { SaasRoute, TemplatePreviewCanvas } from './TemplatePreviewCanvas';

interface TemplatesPageProps {
  theme: SaasTheme;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
  onUseTemplate: (tpl: MotionTemplate) => void;
}

type CategoryFilter = 'all' | 'viral' | 'openmotion' | 'coding' | 'kinetic';
type RatioFilter = 'all' | AspectRatioId;

const CATEGORY_TABS: { id: CategoryFilter; label: string }[] = [
  { id: 'all', label: 'Semua' },
  { id: 'viral', label: 'Viral Ref' },
  { id: 'openmotion', label: 'OpenMotion' },
  { id: 'coding', label: 'Coding & macOS' },
  { id: 'kinetic', label: 'Kinetic & Editorial' },
];

const RATIO_TABS: { id: RatioFilter; label: string }[] = [
  { id: 'all', label: 'Semua rasio' },
  { id: '9:16', label: '9:16 Reels' },
  { id: '16:9', label: '16:9 Wide' },
];

function matchesCategory(tpl: MotionTemplate, cat: CategoryFilter): boolean {
  if (cat === 'all') return true;
  if (cat === 'viral') return tpl.tag.toLowerCase().includes('viral');
  if (cat === 'openmotion') return tpl.tag.toLowerCase().includes('openmotion');
  if (cat === 'coding') return tpl.category === 'coding';
  return tpl.category === 'kinetic';
}

export const TemplatesPage: React.FC<TemplatesPageProps> = ({
  theme,
  user,
  onNavigate,
  onToggleTheme,
  onOpenAuth,
  onUseTemplate,
}) => {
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
        theme={theme}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-gallery-main">
        <header className="saas-page-header">
          <div>
            <h1>
              Galeri {MOTION_TEMPLATES.length} template <em>siap pakai</em>.
            </h1>
            <p>
              Semua template bebas dipakai dan menerima background video, GIF animasi, PNG, atau
              JPG di studio. Tekan Preview untuk melihat gerak kanvas secara langsung.
            </p>
          </div>
          <a
            href="/editor"
            className="saas-btn-primary"
            onClick={(e) => handleLinkClick(e, '/editor')}
          >
            Buka Studio Editor
          </a>
        </header>

        <section className="saas-filter-bar" aria-label="Pencarian dan filter template">
          <div className="saas-search-field">
            <label htmlFor="tpl-search-input" className="saas-field-label">
              Cari template
            </label>
            <input
              id="tpl-search-input"
              type="search"
              className="saas-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Contoh: autocomplete, spotify, dither, macOS"
            />
          </div>

          <div className="saas-filter-groups">
            <div className="saas-chip-row" role="group" aria-label="Filter kategori">
              {CATEGORY_TABS.map((tab) => (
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

            <div className="saas-chip-row" role="group" aria-label="Filter rasio">
              {RATIO_TABS.map((tab) => (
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
          <span>
            Menampilkan <strong>{filteredTemplates.length}</strong> dari {MOTION_TEMPLATES.length}{' '}
            template
          </span>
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
              Reset filter
            </button>
          )}
        </div>

        {filteredTemplates.length === 0 ? (
          <div className="saas-empty-state">
            <h2>Tidak ada template yang cocok dengan pencarian ini</h2>
            <p>
              Filter aktif tidak menemukan preset untuk "{query || category}". Ubah kata kunci
              atau tampilkan kembali seluruh {MOTION_TEMPLATES.length} template.
            </p>
            <button
              type="button"
              className="saas-btn-outline"
              onClick={() => {
                setQuery('');
                setCategory('all');
                setRatio('all');
              }}
            >
              Tampilkan Semua Template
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
                    {isLive && <span className="saas-thumb-live">Berputar</span>}
                  </div>

                  <div className="saas-reel-body">
                    <div className="saas-card-meta-row">
                      <span className="saas-spec-tag">{tpl.tag}</span>
                      <span className="saas-mono-spec">
                        {tpl.category === 'coding' ? 'Coding' : 'Kinetic'} · {tpl.bpm} BPM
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
                        Pakai Template
                      </button>
                      <button
                        type="button"
                        className="saas-btn-outline saas-btn-sm"
                        aria-pressed={isLive}
                        onClick={() =>
                          setActivePreviewId((cur) => (cur === tpl.id ? null : tpl.id))
                        }
                      >
                        {isLive ? 'Jeda' : 'Preview'}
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
