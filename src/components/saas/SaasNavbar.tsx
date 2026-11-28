import React from 'react';
import type { User } from '@supabase/supabase-js';
import { AppLang, UI_COPY } from '../../lib/i18n';
import { MOTION_TEMPLATES } from '../../templates';
import { BrandLogo } from '../BrandLogo';
import type { SaasRoute } from './TemplatePreviewCanvas';

export type SaasTheme = 'light' | 'dark';

interface SaasNavbarProps {
  currentRoute: SaasRoute;
  lang: AppLang;
  theme: SaasTheme;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onOpenAuth: () => void;
}

export const SaasNavbar: React.FC<SaasNavbarProps> = ({
  currentRoute,
  lang,
  theme,
  user,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onOpenAuth,
}) => {
  const t = UI_COPY[lang];

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: SaasRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <>
      <a href="#main-content" className="saas-skip-link">
        {t.skipToContent}
      </a>

      <header className="saas-nav">
        <div className="saas-nav-inner">
          <a
            href="/"
            className="saas-brand-link"
            onClick={(e) => handleLinkClick(e, '/')}
            aria-label={`KINETIC ${t.nav.home}`}
          >
            <BrandLogo size={32} showWordmark subtitle="FREE STUDIO" />
          </a>

          <nav className="saas-nav-links" aria-label={t.nav.mainNavLabel}>
            <a
              href="/"
              className={`saas-nav-link ${currentRoute === '/' ? 'is-active' : ''}`}
              aria-current={currentRoute === '/' ? 'page' : undefined}
              onClick={(e) => handleLinkClick(e, '/')}
            >
              {t.nav.home}
            </a>
            <a
              href="/templates"
              className={`saas-nav-link ${currentRoute === '/templates' ? 'is-active' : ''}`}
              aria-current={currentRoute === '/templates' ? 'page' : undefined}
              onClick={(e) => handleLinkClick(e, '/templates')}
            >
              {t.nav.templates} ({MOTION_TEMPLATES.length})
            </a>
            <a
              href="/docs"
              className={`saas-nav-link ${currentRoute === '/docs' ? 'is-active' : ''}`}
              aria-current={currentRoute === '/docs' ? 'page' : undefined}
              onClick={(e) => handleLinkClick(e, '/docs')}
            >
              {t.nav.docs}
            </a>
            <a
              href="/dashboard"
              className={`saas-nav-link ${currentRoute === '/dashboard' ? 'is-active' : ''}`}
              aria-current={currentRoute === '/dashboard' ? 'page' : undefined}
              onClick={(e) => handleLinkClick(e, '/dashboard')}
            >
              {t.nav.dashboard}
            </a>
          </nav>

          <div className="saas-nav-actions">
            <button
              type="button"
              className="saas-lang-btn"
              onClick={onToggleLang}
              aria-label={t.nav.switchLangLabel}
            >
              <span className={lang === 'id' ? 'is-current' : ''}>ID</span>
              <span aria-hidden="true">/</span>
              <span className={lang === 'en' ? 'is-current' : ''}>EN</span>
            </button>

            <button
              type="button"
              className="saas-theme-btn"
              onClick={onToggleTheme}
              aria-pressed={theme === 'dark'}
              aria-label={theme === 'dark' ? t.nav.switchToLight : t.nav.switchToDark}
            >
              <span className="saas-theme-swatch" aria-hidden="true" />
              <span>{theme === 'dark' ? t.nav.light : t.nav.dark}</span>
            </button>

            <button
              type="button"
              className="saas-btn-outline saas-auth-btn"
              onClick={user ? () => onNavigate('/dashboard') : onOpenAuth}
            >
              {user ? user.email?.split('@')[0] || t.nav.account : t.nav.signIn}
            </button>

            <a
              href="/editor"
              className="saas-btn-primary saas-nav-cta"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              {t.nav.openStudio}
            </a>
          </div>
        </div>
      </header>

      {/* Dedicated Mobile Bottom Navigation (< 900px) */}
      <nav className="saas-mobile-tabbar" aria-label={t.nav.mobileNavLabel}>
        <a
          href="/"
          className={currentRoute === '/' ? 'is-active' : ''}
          aria-current={currentRoute === '/' ? 'page' : undefined}
          onClick={(e) => handleLinkClick(e, '/')}
        >
          {t.nav.home}
        </a>
        <a
          href="/templates"
          className={currentRoute === '/templates' ? 'is-active' : ''}
          aria-current={currentRoute === '/templates' ? 'page' : undefined}
          onClick={(e) => handleLinkClick(e, '/templates')}
        >
          {t.nav.templates}
        </a>
        <a
          href="/docs"
          className={currentRoute === '/docs' ? 'is-active' : ''}
          aria-current={currentRoute === '/docs' ? 'page' : undefined}
          onClick={(e) => handleLinkClick(e, '/docs')}
        >
          {t.nav.docs}
        </a>
        <a
          href="/dashboard"
          className={currentRoute === '/dashboard' ? 'is-active' : ''}
          aria-current={currentRoute === '/dashboard' ? 'page' : undefined}
          onClick={(e) => handleLinkClick(e, '/dashboard')}
        >
          {t.nav.dashboard}
        </a>
        <a
          href="/editor"
          className="is-studio"
          onClick={(e) => handleLinkClick(e, '/editor')}
        >
          {t.nav.studio}
        </a>
      </nav>
    </>
  );
};
