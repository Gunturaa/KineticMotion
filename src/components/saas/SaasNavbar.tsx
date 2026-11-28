import React from 'react';
import type { User } from '@supabase/supabase-js';
import { MOTION_TEMPLATES } from '../../templates';
import { BrandLogo } from '../BrandLogo';
import type { SaasRoute } from './TemplatePreviewCanvas';

export type SaasTheme = 'light' | 'dark';

interface SaasNavbarProps {
  currentRoute: SaasRoute;
  theme: SaasTheme;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
}

export const SaasNavbar: React.FC<SaasNavbarProps> = ({
  currentRoute,
  theme,
  user,
  onNavigate,
  onToggleTheme,
  onOpenAuth,
}) => {
  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: SaasRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <>
      <a href="#main-content" className="saas-skip-link">
        Loncat ke konten utama
      </a>

      <header className="saas-nav">
        <div className="saas-nav-inner">
          <a
            href="/"
            className="saas-brand-link"
            onClick={(e) => handleLinkClick(e, '/')}
            aria-label="KINETIC Beranda"
          >
            <BrandLogo size={32} showWordmark subtitle="FREE STUDIO" />
          </a>

          <nav className="saas-nav-links" aria-label="Navigasi Utama">
            <a
              href="/"
              className={`saas-nav-link ${currentRoute === '/' ? 'is-active' : ''}`}
              aria-current={currentRoute === '/' ? 'page' : undefined}
              onClick={(e) => handleLinkClick(e, '/')}
            >
              Beranda
            </a>
            <a
              href="/templates"
              className={`saas-nav-link ${currentRoute === '/templates' ? 'is-active' : ''}`}
              aria-current={currentRoute === '/templates' ? 'page' : undefined}
              onClick={(e) => handleLinkClick(e, '/templates')}
            >
              Template ({MOTION_TEMPLATES.length})
            </a>
            <a
              href="/dashboard"
              className={`saas-nav-link ${currentRoute === '/dashboard' ? 'is-active' : ''}`}
              aria-current={currentRoute === '/dashboard' ? 'page' : undefined}
              onClick={(e) => handleLinkClick(e, '/dashboard')}
            >
              Dashboard
            </a>
          </nav>

          <div className="saas-nav-actions">
            <button
              type="button"
              className="saas-theme-btn"
              onClick={onToggleTheme}
              aria-pressed={theme === 'dark'}
              aria-label={theme === 'dark' ? 'Ganti ke tema terang' : 'Ganti ke tema gelap'}
            >
              <span className="saas-theme-swatch" aria-hidden="true" />
              <span>{theme === 'dark' ? 'Terang' : 'Gelap'}</span>
            </button>

            <button
              type="button"
              className="saas-btn-outline saas-auth-btn"
              onClick={user ? () => onNavigate('/dashboard') : onOpenAuth}
            >
              {user ? user.email?.split('@')[0] || 'Akun' : 'Masuk'}
            </button>

            <a
              href="/editor"
              className="saas-btn-primary saas-nav-cta"
              onClick={(e) => handleLinkClick(e, '/editor')}
            >
              Buka Studio
            </a>
          </div>
        </div>
      </header>

      {/* Dedicated Mobile Bottom Navigation (< 900px) */}
      <nav className="saas-mobile-tabbar" aria-label="Navigasi Mobile">
        <a
          href="/"
          className={currentRoute === '/' ? 'is-active' : ''}
          aria-current={currentRoute === '/' ? 'page' : undefined}
          onClick={(e) => handleLinkClick(e, '/')}
        >
          Beranda
        </a>
        <a
          href="/templates"
          className={currentRoute === '/templates' ? 'is-active' : ''}
          aria-current={currentRoute === '/templates' ? 'page' : undefined}
          onClick={(e) => handleLinkClick(e, '/templates')}
        >
          Template
        </a>
        <a
          href="/dashboard"
          className={currentRoute === '/dashboard' ? 'is-active' : ''}
          aria-current={currentRoute === '/dashboard' ? 'page' : undefined}
          onClick={(e) => handleLinkClick(e, '/dashboard')}
        >
          Dashboard
        </a>
        <a
          href="/editor"
          className="is-studio"
          onClick={(e) => handleLinkClick(e, '/editor')}
        >
          Studio
        </a>
      </nav>
    </>
  );
};
