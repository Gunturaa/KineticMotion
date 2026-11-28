import React, { useMemo, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { MOTION_TEMPLATES } from '../../templates';
import type { AspectRatioId, MotionTemplate } from '../../types';
import { SaasNavbar } from './SaasNavbar';
import { SaasRoute, TemplatePreviewCanvas } from './TemplatePreviewCanvas';

interface TemplatesPageProps {
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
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
  { id: 'all', label: 'Semua Rasio' },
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
  user,
  onNavigate,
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

  return (
    <div className="saas-page-shell">
      <SaasNavbar
        currentRoute="/templates"
        user={user}
        onNavigate={onNavigate}
        onOpenAuth={onOpenAuth}
      />

      <main className="saas-main saas-gallery-main">
        <header className="saas-page-header">
          <div>
            <span className="saas-section-kicker">GALERI TEMPLATE · GRATIS SEMUA</span>
            <h1>{MOTION_TEMPLATES.length} Template Motion &amp; Lirik Siap Pakai</h1>
            <p>
              Hover atau ketuk kartu untuk melihat animasi berjalan langsung. Setiap template
              mendukung ganti background video, GIF, atau foto di studio.
            </p>
          </div>
          <button
            type="button"
            className="btn-accent"
            onClick={() => onNavigate('/editor')}
          >
            Mulai dari Canvas Kosong
          </button>
        </header>

        <section className="saas-filter-bar" aria-label="Filter Template">
          <div className="saas-search-wrap">
            <label htmlFor="tpl-search-input" className="sr-only">
              Cari template
            </label>
            <input
              id="tpl-search-input"
              type="search"
              className="saas-search-input"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama template, misal: autocomplete, spotify, dither, macOS..."
            />
          </div>

          <div className="saas-filter-groups">
            <div className="saas-chip-row" role="group" aria-label="Filter Kategori">
              {CATEGORY_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`saas-filter-chip ${category === tab.id ? 'is-active' : ''}`}
                  onClick={() => setCategory(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="saas-chip-row" role="group" aria-label="Filter Rasio">
              {RATIO_TABS.map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className={`saas-filter-chip ${ratio === tab.id ? 'is-active' : ''}`}
                  onClick={() => setRatio(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <div className="saas-gallery-count">
          Menampilkan <strong>{filteredTemplates.length}</strong> dari {MOTION_TEMPLATES.length} template
          {(query || category !== 'all' || ratio !== 'all') && (
            <button
              type="button"
              className="saas-inline-link"
              onClick={() => {
                setQuery('');
                setCategory('all');
                setRatio('all');
              }}
            >
              Reset Filter
            </button>
          )}
        </div>

        {filteredTemplates.length === 0 ? (
          <div className="saas-empty-state">
            <h2>Tidak ada template yang cocok</h2>
            <p>Coba kata kunci lain atau ubah filter kategori dan rasio di atas.</p>
            <button
              type="button"
              className="btn-ghost"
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
          <div className="saas-tpl-grid">
            {filteredTemplates.map((tpl) => {
              const isLive = activePreviewId === tpl.id;
              return (
                <article
                  key={tpl.id}
                  className={`saas-tpl-card ${isLive ? 'is-live' : ''}`}
                  onMouseEnter={() => setActivePreviewId(tpl.id)}
                  onMouseLeave={() => setActivePreviewId((cur) => (cur === tpl.id ? null : cur))}
                >
                  <div
                    className="saas-tpl-thumb"
                    onClick={() => setActivePreviewId((cur) => (cur === tpl.id ? null : tpl.id))}
                  >
                    <TemplatePreviewCanvas
                      template={tpl}
                      animate={isLive}
                      cameraMode="word"
                      className="saas-tpl-canvas"
                    />
                    <span className="saas-tpl-ratio-badge">{tpl.aspectRatio}</span>
                    {isLive ? (
                      <span className="saas-tpl-live-badge">LIVE</span>
                    ) : (
                      <span className="saas-tpl-hint-badge">Preview</span>
                    )}
                  </div>

                  <div className="saas-tpl-body">
                    <div className="saas-tpl-meta">
                      <span className="saas-tpl-tag">{tpl.tag}</span>
                      <span className="saas-tpl-cat">
                        {tpl.category === 'coding' ? 'Coding' : 'Kinetic'} · {tpl.bpm} BPM
                      </span>
                    </div>
                    <h3>{tpl.name}</h3>
                    <p>{tpl.description}</p>
                    <button
                      type="button"
                      className="btn-accent saas-tpl-use-btn"
                      onClick={() => onUseTemplate(tpl)}
                    >
                      Pakai Template
                    </button>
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
