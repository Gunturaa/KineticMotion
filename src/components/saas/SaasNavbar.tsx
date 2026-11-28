import React from 'react';
import type { User } from '@supabase/supabase-js';
import { MOTION_TEMPLATES } from '../../templates';
import type { SaasRoute } from './TemplatePreviewCanvas';

interface SaasNavbarProps {
  currentRoute: SaasRoute;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onOpenAuth: () => void;
}

export const SaasNavbar: React.FC<SaasNavbarProps> = ({
  currentRoute,
  user,
  onNavigate,
  onOpenAuth,
}) => {
  return (
    <header className="saas-nav">
      <div className="saas-nav-inner">
        <button
          type="button"
          className="saas-brand-btn"
          onClick={() => onNavigate('/')}
          aria-label="KINETIC Beranda"
        >
          <span className="brand-mark" aria-hidden="true" />
          <span className="saas-brand-name">KINETIC</span>
          <span className="saas-free-pill">FREE</span>
        </button>

        <nav className="saas-nav-links" aria-label="Navigasi Utama">
          <button
            type="button"
            className={`saas-nav-link ${currentRoute === '/' ? 'is-active' : ''}`}
            onClick={() => onNavigate('/')}
          >
            Beranda
          </button>
          <button
            type="button"
            className={`saas-nav-link ${currentRoute === '/templates' ? 'is-active' : ''}`}
            onClick={() => onNavigate('/templates')}
          >
            Template ({MOTION_TEMPLATES.length})
          </button>
          <button
            type="button"
            className={`saas-nav-link ${currentRoute === '/dashboard' ? 'is-active' : ''}`}
            onClick={() => onNavigate('/dashboard')}
          >
            Dashboard
          </button>
        </nav>

        <div className="saas-nav-actions">
          <button
            type="button"
            className="btn-ghost saas-auth-btn"
            onClick={user ? () => onNavigate('/dashboard') : onOpenAuth}
          >
            {user ? user.email?.split('@')[0] || 'Akun' : 'Masuk'}
          </button>
          <button
            type="button"
            className="btn-accent saas-cta-btn"
            onClick={() => onNavigate('/editor')}
          >
            Buka Studio
          </button>
        </div>
      </div>
    </header>
  );
};
