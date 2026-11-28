import React from 'react';
import type { User } from '@supabase/supabase-js';
import { AppLang, UI_COPY } from '../../lib/i18n';
import { BrandLogo } from '../BrandLogo';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import type { SaasRoute } from './TemplatePreviewCanvas';

interface LegalPageProps {
  mode: 'privacy' | 'terms';
  lang: AppLang;
  theme: SaasTheme;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onOpenAuth: () => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({
  mode,
  lang,
  theme,
  user,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onOpenAuth,
}) => {
  const t = UI_COPY[lang];
  const l = t.legal;

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: SaasRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <div className="saas-page-shell" data-theme={theme}>
      <SaasNavbar
        currentRoute={mode === 'privacy' ? '/privacy' : '/terms'}
        lang={lang}
        theme={theme}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-legal-main">
        <header className="saas-page-header">
          <div>
            <h1>{mode === 'privacy' ? l.privacyTitle : l.termsTitle}</h1>
            <p>{mode === 'privacy' ? l.privacySub : l.termsSub}</p>
          </div>
          <a
            href="/editor"
            className="saas-btn-outline"
            onClick={(e) => handleLinkClick(e, '/editor')}
          >
            {l.backToStudio}
          </a>
        </header>

        {mode === 'privacy' ? (
          lang === 'en' ? (
            <article className="saas-legal-article">
              <section>
                <h2>1. Local Processing in Your Browser</h2>
                <p>
                  When you use KINETIC without signing in, all lyrics, images, animated GIFs,
                  background videos, audio files, and 1080p60 video rendering run locally in your
                  browser. Your latest draft is stored in browser localStorage so you do not lose
                  work on refresh.
                </p>
              </section>
              <section>
                <h2>2. Optional Account &amp; Cloud Projects</h2>
                <p>
                  If you create a free account and click Save to Cloud, we store your email address
                  (via Supabase Auth) and the project data you explicitly save (lyrics, template
                  settings, audio file, and custom layer media) in private storage accessible only
                  to your account.
                </p>
              </section>
              <section>
                <h2>3. Lyric Search &amp; AI Transcribe</h2>
                <p>
                  When you click Search Lyrics, the track query is sent to the public LRCLIB
                  service. When you trigger AI Transcribe, the selected audio slice is sent via an
                  authenticated Edge Function to Groq Whisper solely to return synced lyrics and
                  word timestamps.
                </p>
              </section>
              <section>
                <h2>4. Data Deletion</h2>
                <p>
                  You can delete any cloud project along with its stored audio and media files at
                  any time from the Dashboard. Deletion immediately removes the database row and
                  associated storage objects.
                </p>
              </section>
            </article>
          ) : (
            <article className="saas-legal-article">
              <section>
                <h2>1. Pengolahan Lokal di Browser</h2>
                <p>
                  Saat kamu menggunakan KINETIC tanpa login, seluruh lirik, gambar, GIF, video
                  background, file audio, dan proses render video 1080p60 berjalan langsung di
                  browser perangkatmu. Draf terakhir disimpan sementara di localStorage browser agar
                  tidak hilang saat halaman dimuat ulang.
                </p>
              </section>
              <section>
                <h2>2. Data Akun &amp; Proyek Cloud (Opsional)</h2>
                <p>
                  Jika kamu membuat akun gratis dan menekan tombol Simpan ke Cloud, kami menyimpan
                  alamat email akun (melalui Supabase Auth) serta data proyek yang kamu pilih untuk
                  disimpan (teks lirik, pengaturan template, file audio, dan media layer) di database
                  dan penyimpanan privat yang hanya bisa diakses oleh akunmu sendiri.
                </p>
              </section>
              <section>
                <h2>3. Fitur Pencarian Lirik &amp; AI Transcribe</h2>
                <p>
                  Saat kamu secara manual menekan Cari Lirik, kata kunci judul lagu dikirim ke layanan
                  publik LRCLIB. Saat kamu menekan AI Transcribe, potongan audio yang kamu pilih
                  dikirim melalui Edge Function terautentikasi ke penyedia transkripsi (Groq Whisper)
                  hanya untuk menghasilkan teks lirik beserta timestamp, dan tidak disimpan permanen
                  oleh fungsi transkripsi.
                </p>
              </section>
              <section>
                <h2>4. Penghapusan Data</h2>
                <p>
                  Kamu dapat menghapus proyek cloud beserta seluruh file audio dan medianya kapan saja
                  dari halaman Dashboard. Penghapusan langsung membersihkan baris database dan file
                  terkait di storage.
                </p>
              </section>
            </article>
          )
        ) : lang === 'en' ? (
          <article className="saas-legal-article">
            <section>
              <h2>1. Full-Free Service &amp; Fair Limits</h2>
              <p>
                KINETIC is provided free without forced watermarks. To keep free cloud storage fast
                for everyone, fair limits apply (currently up to 10 cloud projects per account, 20
                MB max audio file, and 25 MB max per media layer).
              </p>
            </section>
            <section>
              <h2>2. Audio, Lyrics &amp; Media Copyrights</h2>
              <p>
                You are solely responsible for the rights and permissions of any songs, audio clips,
                lyrics, images, GIFs, or videos you upload and publish to third-party platforms
                (such as TikTok, Instagram, or YouTube). KINETIC operates strictly as a visual
                editing tool.
              </p>
            </section>
            <section>
              <h2>3. Fair Use</h2>
              <p>
                Abusing cloud storage or the AI Transcribe endpoint through automated scraping,
                spam, or unlawful uploads is prohibited.
              </p>
            </section>
            <section>
              <h2>4. Backups &amp; Availability</h2>
              <p>
                We recommend downloading periodic .JSON project backups and saving exported videos
                locally. KINETIC is provided as-is without uptime guarantees.
              </p>
            </section>
          </article>
        ) : (
          <article className="saas-legal-article">
            <section>
              <h2>1. Status Layanan Gratis Penuh</h2>
              <p>
                KINETIC disediakan secara gratis tanpa watermark paksa. Untuk menjaga kestabilan
                server penyimpanan cloud gratis, akun dapat dikenai batas wajar ukuran file dan
                jumlah proyek cloud (saat ini maksimal 10 proyek cloud, audio maksimal 20 MB, dan
                media layer maksimal 25 MB per file).
              </p>
            </section>
            <section>
              <h2>2. Hak Cipta Audio, Lirik &amp; Media</h2>
              <p>
                Kamu bertanggung jawab penuh atas legalitas dan izin hak cipta dari lagu, rekaman
                suara, lirik, foto, GIF, atau video yang kamu unggah dan publikasikan ke platform
                pihak ketiga (seperti TikTok, Instagram, atau YouTube). KINETIC hanya berperan
                sebagai alat penyuntingan visual.
              </p>
            </section>
            <section>
              <h2>3. Penggunaan Wajar</h2>
              <p>
                Pengguna dilarang menyalahgunakan fitur penyimpanan cloud atau endpoint AI
                Transcribe untuk spam, unggahan konten melanggar hukum, atau otomatisasi massal yang
                mengganggu pengguna lain.
              </p>
            </section>
            <section>
              <h2>4. Ketersediaan &amp; Cadangan Data</h2>
              <p>
                Kami selalu menganjurkan untuk juga menyimpan salinan proyek lewat tombol Simpan
                .JSON dan mengunduh hasil video setelah export selesai. KINETIC disediakan apa
                adanya tanpa jaminan bebas gangguan 100%.
              </p>
            </section>
          </article>
        )}
      </main>

      <footer className="saas-footer">
        <div className="saas-footer-inner">
          <BrandLogo size={26} showWordmark subtitle="LIRIK STUDIO" />
          <nav className="saas-footer-links" aria-label={t.nav.footerNavLabel}>
            <a href="/" onClick={(e) => handleLinkClick(e, '/')}>
              {t.nav.home}
            </a>
            <a href="/templates" onClick={(e) => handleLinkClick(e, '/templates')}>
              {t.nav.templates}
            </a>
            <a href="/docs" onClick={(e) => handleLinkClick(e, '/docs')}>
              {t.nav.docs}
            </a>
            <a href="/dashboard" onClick={(e) => handleLinkClick(e, '/dashboard')}>
              {t.nav.dashboard}
            </a>
            <a href="/privacy" onClick={(e) => handleLinkClick(e, '/privacy')}>
              {t.nav.privacy}
            </a>
            <a href="/terms" onClick={(e) => handleLinkClick(e, '/terms')}>
              {t.nav.terms}
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
};
