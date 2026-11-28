import React from 'react';
import type { User } from '@supabase/supabase-js';
import { BrandLogo } from '../BrandLogo';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import type { SaasRoute } from './TemplatePreviewCanvas';

interface LegalPageProps {
  mode: 'privacy' | 'terms';
  theme: SaasTheme;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onOpenAuth: () => void;
}

export const LegalPage: React.FC<LegalPageProps> = ({
  mode,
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
    <div className="saas-page-shell" data-theme={theme}>
      <SaasNavbar
        currentRoute={mode === 'privacy' ? '/privacy' : '/terms'}
        theme={theme}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-legal-main">
        <header className="saas-page-header">
          <div>
            <h1>{mode === 'privacy' ? 'Kebijakan Privasi' : 'Ketentuan Layanan'}</h1>
            <p>
              {mode === 'privacy'
                ? 'Penjelasan singkat dan terbuka mengenai data apa yang diproses lokal di browser serta data apa yang disimpan saat kamu memakai akun cloud KINETIC.'
                : 'Aturan penggunaan studio web KINETIC untuk pembuatan video lirik, penyimpanan proyek cloud, dan tanggung jawab hak cipta audio.'}
            </p>
          </div>
          <a
            href="/editor"
            className="saas-btn-outline"
            onClick={(e) => handleLinkClick(e, '/editor')}
          >
            Kembali ke Studio
          </a>
        </header>

        {mode === 'privacy' ? (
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
            <a href="/privacy" onClick={(e) => handleLinkClick(e, '/privacy')}>
              Privasi
            </a>
            <a href="/terms" onClick={(e) => handleLinkClick(e, '/terms')}>
              Ketentuan
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
};
