import React from 'react';
import type { User } from '@supabase/supabase-js';
import { AppLang, UI_COPY } from '../../lib/i18n';
import { BrandLogo } from '../BrandLogo';
import { SaasNavbar, SaasTheme } from './SaasNavbar';
import type { SaasRoute } from './TemplatePreviewCanvas';

interface DocsPageProps {
  theme: SaasTheme;
  lang: AppLang;
  user: User | null;
  onNavigate: (route: SaasRoute) => void;
  onToggleTheme: () => void;
  onToggleLang: () => void;
  onOpenAuth: () => void;
}

interface DocSection {
  id: string;
  num: string;
  title: string;
  summary: string;
  points: { label: string; detail: string }[];
  tip?: string;
}

const DOCS_CONTENT: Record<
  AppLang,
  {
    heading: string;
    sub: string;
    openStudio: string;
    tocTitle: string;
    sections: DocSection[];
    shortcutsTitle: string;
    shortcuts: { key: string; desc: string }[];
    troubleTitle: string;
    troubleItems: { q: string; a: string }[];
  }
> = {
  id: {
    heading: 'Panduan lengkap memakai KINETIC.',
    sub: 'Dokumentasi langkah demi langkah untuk seluruh fitur studio: potong reff, sinkronisasi lirik per kata, background video atau GIF, gizmo visual ala CapCut, export 1080p60, sampai cloud save.',
    openStudio: 'Buka Studio Sekarang',
    tocTitle: 'Daftar Isi',
    sections: [
      {
        id: 'mulai-cepat',
        num: '01',
        title: 'Mulai Cepat (Video Pertama dalam 3 Menit)',
        summary:
          'Kamu bisa langsung membuat video tanpa daftar akun. Seluruh fitur render berjalan langsung di browser.',
        points: [
          {
            label: 'Buka Studio atau Pilih Template',
            detail:
              'Masuk ke /editor atau pilih salah satu dari 27 preset di halaman Template (/templates) lalu klik Pakai Template.',
          },
          {
            label: 'Masukkan Audio (atau pakai Audio Demo)',
            detail:
              'Di panel kiri (Lirik & Audio), klik Upload Audio (MP3/WAV). Jika belum menyiapkan file lagu, klik tombol Audio Demo untuk memuat beat 120 BPM bebas royalti secara instan.',
          },
          {
            label: 'Sesuaikan Lirik & Gaya',
            detail:
              'Edit teks lirik dan waktunya, ganti judul/artis di panel kanan, lalu tekan tombol Play di bawah kanvas untuk meninjau gerakan secara real-time.',
          },
          {
            label: 'Export Tanpa Watermark',
            detail:
              'Buka bagian Export di panel kanan, pilih resolusi (720p/1080p), FPS (30/60), dan format (MP4/MOV/MOV Alpha), lalu tekan Mulai Export.',
          },
        ],
        tip: 'Di layar HP (< 900px), gunakan 3 tab di bagian bawah studio: Stage (kanvas & timeline), Lirik & Audio, serta Template & Export.',
      },
      {
        id: 'audio-potong-reff',
        num: '02',
        title: 'Upload Audio & Potong Reff di Waveform',
        summary:
          'Untuk konten Reels, TikTok, atau Shorts (15 sampai 30 detik), kamu tidak perlu memotong MP3 di aplikasi lain terlebih dahulu.',
        points: [
          {
            label: 'Buka Strip Potong Reff',
            detail:
              'Setelah MP3/WAV dimuat, klik tombol Potong Reff di atas waveform. Dua handle hijau/merah (IN dan OUT) akan muncul di garis gelombang suara.',
          },
          {
            label: 'Geser IN / OUT atau Pakai Tombol Cepat',
            detail:
              'Geser langsung handle IN (awal) dan OUT (akhir), atau putar lagu lalu klik Set Mulai / Set Selesai di posisi playhead. Tersedia juga preset panjang klip cepat 15s, 30s, dan Reset.',
          },
          {
            label: 'Mode Klip (Lirik / Penuh / Kustom)',
            detail:
              'Klik badge mode klip di bar transport untuk berpindah antara rentang Lirik (mengikuti lirik pertama sampai terakhir), Penuh (seluruh lagu), atau Kustom (mengikuti potongan IN/OUT).',
          },
          {
            label: 'Potong Reff Langsung dari Daftar Lirik',
            detail:
              'Jika kamu mengimpor lirik 1 lagu penuh dari LRCLIB, klik tombol Potong Reff di panel Lirik, klik baris Awal dan baris Akhir reff, lalu klik Ambil Bagian Ini. Tersedia tombol Urungkan Potong jika salah pilih.',
          },
        ],
      },
      {
        id: 'lirik-sync',
        num: '03',
        title: 'Input Lirik, LRCLIB, AI Transcribe & Tap Sync',
        summary:
          'Ada 5 cara memasukkan dan menyinkronkan waktu lirik agar tepat dengan vokal.',
        points: [
          {
            label: 'Auto-Match & Cari Lirik (LRCLIB)',
            detail:
              'Saat kamu upload MP3, KINETIC otomatis menebak judul dari nama file dan menawarkan lirik tersinkronisasi dari LRCLIB jika ditemukan. Kamu juga bisa klik Cari Lirik untuk mencari manual.',
          },
          {
            label: 'AI Transcribe (Timestamp Per Kata)',
            detail:
              'Memerlukan login akun gratis. Pilih bahasa (Auto/ID/EN) lalu jalankan AI Transcribe. Centang opsi gunakan potongan rentang (Potong Reff) agar hanya bagian 15-30 detik yang dikirim ke Groq Whisper sehingga proses cepat dan menghasilkan timestamp per kata akurat.',
          },
          {
            label: 'Import .LRC / .SRT & Bulk Paste',
            detail:
              'Klik Import .LRC untuk memuat file lirik bertimestamp, atau pakai Bulk Paste untuk menempel banyak baris sekaligus (mendukung format [00:12.40] teks maupun teks polos).',
          },
          {
            label: 'Tap Sync dengan Tombol Spasi',
            detail:
              'Aktifkan Tap Sync, putar lagu, lalu tekan tombol Spasi (atau tombol Tap di layar) setiap kali baris lirik berikutnya masuk.',
          },
          {
            label: 'Sorotan Kata (*emphasis*) & Geser Waktu',
            detail:
              'Bungkus kata penting dengan tanda bintang seperti: under the *neon* lights. Kata bertanda bintang otomatis memakai warna aksen template. Gunakan tombol -0.25s / +0.25s untuk menggeser semua waktu jika agak cepat/lambat, atau Nolkan ke 0:00.',
          },
        ],
      },
      {
        id: 'template-gaya',
        num: '04',
        title: '27 Template & 4 Kelompok Gaya',
        summary:
          'Seluruh template bisa diganti kapan saja tanpa menghapus lirik maupun custom background yang sudah kamu pasang.',
        points: [
          {
            label: 'Viral Ref (3 Template Coding)',
            detail:
              'Red Cursor Macro Code (kursor merah menyala + jejak gema 3D), Autocomplete Reflection (popup IntelliSense VS Code + refleksi cermin + zoom-out), dan Fairy.js Vector Sketch (kode dengan sketsa vektor dot-matrix).',
          },
          {
            label: 'OpenMotion (6 Template Grafis)',
            detail:
              'Echo Stack Type, Neon Outline Type, Shutter Bands, Corner Frames HUD, One-Bit Dither, dan Aurora Gradient.',
          },
          {
            label: 'Coding & macOS (10 Template)',
            detail:
              'Code Rain IDE, macOS VS Code, Terminal Zsh, Spotlight, Finder Folders, Git Diff Commit, Neovim CRT Matrix, JSON API Stream, CI Build Runner, dan macOS Jupyter Cell.',
          },
          {
            label: 'Spotify & Kinetic Editorial (8 Template)',
            detail:
              'Spotify Camera Lyrics (UI Now Playing + kartu Lyrics responsif), Collage Whip-Pan, Pop-Punk Starburst, Swiss Kinetic, Polaroid Cinema, Chat OS Pop, Camera Stack, dan Threshold Glitch.',
          },
        ],
      },
      {
        id: 'kamera-beat-ketik',
        num: '05',
        title: 'Kamera Per Kata, Beat Mode & Animasi Ketik',
        summary:
          'Atur bagaimana kamera bergerak, bagaimana animasi ketikan tampil, dan seberapa kuat reaksi terhadap musik.',
        points: [
          {
            label: 'Kamera Kalimat vs Per Kata',
            detail:
              'Mode Kalimat menjaga satu baris penuh tetap nyaman dibaca. Mode Per Kata membuat kamera melakukan zoom-pan halus mengikuti setiap kata aktif secara dinamis.',
          },
          {
            label: 'Animasi Mengalir Biasa vs Ketik Per Kata',
            detail:
              'Di panel Inspector, mode Ketik Per Kata bersifat opsional (default Mengalir Biasa). Aktifkan Ketik Per Kata jika ingin huruf muncul satu per satu sesuai ketukan tiap kata.',
          },
          {
            label: 'Beat Mode: Audio / BPM / None',
            detail:
              'Pilih Audio agar zoom dan guncangan membaca dentuman bass asli dari MP3, pilih BPM untuk ritme konstan sesuai angka BPM, atau None untuk gerak mulus tanpa hentakan beat.',
          },
          {
            label: 'Rasio Kanvas',
            detail:
              'Ubah cepat antara 9:16 (Reels/TikTok/Shorts), 16:9 (YouTube/Landscape), dan 1:1 (Feed persegi) dari toolbar atas kanvas.',
          },
        ],
      },
      {
        id: 'background-layer',
        num: '06',
        title: 'Background Universal (Video, GIF, PNG, JPG) & Layer',
        summary:
          'Semua 27 template mendukung latar belakang media kustom serta penambahan layer overlay bebas.',
        points: [
          {
            label: 'Ganti Background di Semua Template',
            detail:
              'Klik Ganti Background (Video/GIF/Foto) di panel kiri atau di layer Background pada Inspector. Mendukung MP4, WebM, GIF animasi (bergerak penuh saat preview & export), PNG, dan JPG.',
          },
          {
            label: 'Tetap Terjaga Saat Ganti Template',
            detail:
              'Background kustom tidak akan hilang saat kamu mencoba-coba berpindah antar 27 template. Template seperti Spotify, Code Rain, Dither, dan Aurora otomatis menyesuaikan transparansinya agar background tetap terlihat jelas.',
          },
          {
            label: 'Kontrol Blur, Dim & Kecepatan',
            detail:
              'Atur Video Blur, Gelap/Dim agar teks lirik tetap terbaca tajam, Playback Speed untuk memperlambat/mempercepat video atau GIF, serta toggle Beat React.',
          },
          {
            label: 'Layer Tambahan & Audio Visualizer',
            detail:
              'Drag-and-drop gambar/GIF/video langsung ke atas kanvas, atau tambah layer Audio Visualizer (bars, wave, ring) dan atur urutan tumpukannya di panel Layer.',
          },
        ],
      },
      {
        id: 'gizmo-timeline',
        num: '07',
        title: 'Kontrol Visual ala CapCut (Gizmo Kanvas & Durasi Layer)',
        summary:
          'Tidak perlu menebak angka koordinat X/Y; semua posisi, zoom, rotasi, crop, dan durasi bisa diatur langsung secara visual.',
        points: [
          {
            label: 'Mode Transform di Kanvas',
            detail:
              'Klik layer media (GIF, gambar, video, visualizer) di kanvas atau daftar Layer. Geser badan kotak untuk memindahkan (otomatis menempel ke garis tengah magnetik), tarik 4 sudut untuk memperbesar/memperkecil, tarik gagang atas untuk memutar (snap 0°, 45°, 90°), atau gunakan scroll mouse / pinch 2 jari di HP.',
          },
          {
            label: 'Mode Crop Visual',
            detail:
              'Klik tombol Crop pada toolbar gizmo di kanvas untuk masuk mode pemotongan (muncul grid rule-of-thirds). Geser dan zoom isi gambar/GIF di dalam bingkai, lalu pilih rasio bingkai (Original, 1:1, 4:5, 16:9, 9:16, atau Lingkaran).',
          },
          {
            label: 'Timeline Durasi Layer',
            detail:
              'Di bawah waveform, setiap layer media punya bar durasi berwarna. Tarik ujung kiri (mulai tampil), tarik ujung kanan (selesai tampil), atau geser badan bar untuk memindahkan kapan GIF/video/visualizer muncul di dalam video.',
          },
        ],
      },
      {
        id: 'export-video',
        num: '08',
        title: 'Export 1080p60 (MP4, MOV, MOV Alpha) & Tips Perangkat',
        summary:
          'Render dilakukan langsung di perangkat kamu dengan kualitas bersih tanpa watermark.',
        points: [
          {
            label: 'MP4 (H.264 + AAC)',
            detail:
              'Format paling universal untuk TikTok, Instagram Reels, YouTube Shorts, WhatsApp, Android, iPhone, dan CapCut.',
          },
          {
            label: 'MOV Alpha (ProRes 4444 Transparan)',
            detail:
              'Gunakan format ini jika ingin mengekspor teks lirik dengan latar transparan untuk ditempel sebagai overlay di CapCut Desktop, Premiere Pro, atau After Effects (matikan visibilitas layer Background terlebih dahulu).',
          },
          {
            label: 'FFmpeg.wasm di Browser',
            detail:
              'Saat export MP4/MOV pertama kali di web online, browser akan mengunduh modul FFmpeg.wasm (~25 MB) sekali saja dan menyimpannya di cache. Jaga tab tetap terbuka dan layar menyala selama proses rekaman & konversi.',
          },
          {
            label: 'Tips Khusus HP (Android & iPhone)',
            detail:
              'Untuk klip 15-30 detik di HP dengan RAM terbatas, 720p 30fps jauh lebih cepat dan stabil daripada 1080p 60fps. Di Safari iPhone, browser langsung merekam ke MP4 H.264 native.',
          },
        ],
      },
      {
        id: 'simpan-cloud',
        num: '09',
        title: 'Simpan Proyek (.JSON), Cloud Projects & Akun',
        summary:
          'Pilih antara penyimpanan lokal otomatis, file cadangan .JSON, atau sinkronisasi Cloud gratis.',
        points: [
          {
            label: 'Autosave Lokal & File .JSON',
            detail:
              'Setiap perubahan otomatis tersimpan di browser (localStorage). Kamu juga bisa klik Simpan .JSON untuk mengunduh file proyek (.lirikproj.json) dan membukanya kembali lewat Buka .JSON.',
          },
          {
            label: 'Cloud Projects Gratis (Supabase)',
            detail:
              'Login gratis untuk menyimpan proyek beserta audio MP3 dan media layer ke penyimpanan privat, lalu kelola dari halaman Dashboard (/dashboard). Batas wajar akun gratis: maksimal 10 proyek cloud, audio maks 20 MB, dan media layer maks 25 MB per file.',
          },
          {
            label: 'Lupa & Reset Password',
            detail:
              'Klik tombol Lupa password? di jendela Login untuk menerima tautan reset ke emailmu dan membuat password baru langsung di aplikasi.',
          },
        ],
      },
    ],
    shortcutsTitle: 'Pintasan & Gestur Cepat',
    shortcuts: [
      { key: 'Space (saat Tap Sync aktif)', desc: 'Menandai timestamp baris lirik berikutnya secara langsung.' },
      { key: 'Scroll Wheel / Pinch 2 Jari', desc: 'Memperbesar atau memperkecil skala layer yang dipilih di kanvas.' },
      { key: 'Drag Layer ke Tengah', desc: 'Mengaktifkan garis bantu magnetik (snap) tepat di pusat X/Y.' },
      { key: 'Escape', desc: 'Menutup jendela modal Login / Cloud Projects.' },
    ],
    troubleTitle: 'Pemecahan Masalah Umum',
    troubleItems: [
      {
        q: 'AI Transcribe meminta login atau gagal memproses?',
        a: 'Endpoint AI Transcribe dilindungi autentikasi akun gratis untuk mencegah spam. Pastikan kamu sudah login lewat tombol Masuk / Cloud, lalu aktifkan Potong Reff (15-30 detik) sebelum menjalankan AI Transcribe.',
      },
      {
        q: 'Export terasa lambat atau berhenti di HP?',
        a: 'Pastikan layar HP tidak mati/terkunci saat proses render berjalan, dan coba turunkan pengaturan Export ke 720p 30fps untuk klip panjang agar penggunaan memori browser tetap ringan.',
      },
      {
        q: 'Lirik muncul terlalu cepat atau terlambat sedikit dari lagu?',
        a: 'Gunakan tombol geser waktu -0.25s atau +0.25s di panel Lirik & Audio untuk menggeser seluruh baris sekaligus sampai pas dengan vokal.',
      },
      {
        q: 'Background kustom terlalu terang sehingga teks lirik susah dibaca?',
        a: 'Pilih layer Background di panel Inspector lalu naikkan slider Gelap/Dim dan sedikit Blur agar kontras teks lirik tetap tajam.',
      },
    ],
  },
  en: {
    heading: 'Complete guide to using KINETIC.',
    sub: 'Step-by-step documentation for every studio feature: chorus trimming, word-level lyric sync, universal video or GIF backgrounds, CapCut-style canvas gizmos, 1080p60 export, and cloud projects.',
    openStudio: 'Open Studio Now',
    tocTitle: 'Contents',
    sections: [
      {
        id: 'mulai-cepat',
        num: '01',
        title: 'Quick Start (First Video in 3 Minutes)',
        summary:
          'You can create and export videos right away without signing up. Everything renders directly inside your browser.',
        points: [
          {
            label: 'Open the Studio or Pick a Template',
            detail:
              'Go to /editor or pick any of the 27 presets in the Templates gallery (/templates) and click Use Template.',
          },
          {
            label: 'Load Audio (or Try Built-in Demo Audio)',
            detail:
              'In the left panel (Lyrics & Audio), click Upload Audio (MP3/WAV). If you do not have an audio file handy, click Audio Demo to load a royalty-free 120 BPM beat instantly.',
          },
          {
            label: 'Edit Lyrics & Preview Live',
            detail:
              'Adjust lyric lines and timestamps, set your track title/artist in the right panel, and hit Play beneath the canvas to watch real-time motion.',
          },
          {
            label: 'Export Clean Without Watermarks',
            detail:
              'Open the Export section in the right panel, pick resolution (720p/1080p), FPS (30/60), and format (MP4/MOV/MOV Alpha), then start rendering.',
          },
        ],
        tip: 'On phones (< 900px), switch smoothly between the 3 bottom studio tabs: Stage (canvas & timeline), Lyrics & Audio, and Templates & Export.',
      },
      {
        id: 'audio-potong-reff',
        num: '02',
        title: 'Audio Upload & Chorus Trimming on the Waveform',
        summary:
          'For 15 to 30 second Reels, TikTok, or Shorts clips, you can isolate the chorus directly inside KINETIC without external audio cutters.',
        points: [
          {
            label: 'Open the Trim Strip (Potong Reff)',
            detail:
              'Once your MP3/WAV is loaded, toggle the trim strip above the waveform to reveal draggable IN and OUT handles.',
          },
          {
            label: 'Drag IN / OUT or Use Quick Presets',
            detail:
              'Drag the IN and OUT markers directly, or play the track and set start/end at the current playhead. Quick duration buttons (15s, 30s, Reset) are also available.',
          },
          {
            label: 'Clip Range Modes (Lyrics / Full / Custom)',
            detail:
              'Click the clip badge on the transport bar to cycle between Lyrics range (first to last lyric), Full track, or Custom (your IN/OUT trim range).',
          },
          {
            label: '2-Click Lyric Range Cutter',
            detail:
              'When importing full-song lyrics from LRCLIB, use the lyric range cutter in the left panel: pick the first and last chorus line, apply the cut, and use Undo anytime if needed.',
          },
        ],
      },
      {
        id: 'lirik-sync',
        num: '03',
        title: 'Lyrics Input, LRCLIB, AI Transcribe & Tap Sync',
        summary:
          'Five ways to import and lock lyric timings precisely to vocals.',
        points: [
          {
            label: 'Auto-Match & Search (LRCLIB)',
            detail:
              'Uploading an MP3 automatically parses the filename to suggest synced lyrics from LRCLIB. You can also run manual searches anytime.',
          },
          {
            label: 'AI Transcribe (Word-Level Timestamps)',
            detail:
              'Requires a free account. Pick language (Auto/ID/EN) and run AI Transcribe. Enable the trimmed range option so only your 15-30 second chorus is sent to Groq Whisper for fast, word-accurate timestamps.',
          },
          {
            label: 'Import .LRC / .SRT & Bulk Paste',
            detail:
              'Load existing .LRC files directly or paste multiple lines at once via Bulk Paste (supports both [00:12.40] timestamps and plain text).',
          },
          {
            label: 'Tap Sync with Spacebar',
            detail:
              'Turn on Tap Sync, play the track, and tap Space (or the on-screen Tap button) as each lyric line begins.',
          },
          {
            label: 'Word Emphasis (*word*) & Time Shift',
            detail:
              'Wrap any word in asterisks like: under the *neon* lights to highlight it in the template accent color. Use -0.25s / +0.25s buttons to nudge all timestamps together, or normalize the first line to 0:00.',
          },
        ],
      },
      {
        id: 'template-gaya',
        num: '04',
        title: '27 Templates Across 4 Style Families',
        summary:
          'Switch between any template freely without losing your lyrics or custom background media.',
        points: [
          {
            label: 'Viral Ref (3 Coding Presets)',
            detail:
              'Red Cursor Macro Code (glowing cursor + 3D echo trail), Autocomplete Reflection (VS Code IntelliSense popup + mirror reflections + pull-back zoom), and Fairy.js Vector Sketch (code paired with dot-matrix vector art).',
          },
          {
            label: 'OpenMotion (6 Motion Graphics Recipes)',
            detail:
              'Echo Stack Type, Neon Outline Type, Shutter Bands, Corner Frames HUD, One-Bit Dither, and Aurora Gradient.',
          },
          {
            label: 'Coding & macOS (10 Presets)',
            detail:
              'Code Rain IDE, macOS VS Code, Terminal Zsh, Spotlight, Finder Folders, Git Diff Commit, Neovim CRT Matrix, JSON API Stream, CI Build Runner, and macOS Jupyter Cell.',
          },
          {
            label: 'Spotify & Kinetic Editorial (8 Presets)',
            detail:
              'Spotify Camera Lyrics (proportional Now Playing + clipped Lyrics card), Collage Whip-Pan, Pop-Punk Starburst, Swiss Kinetic, Polaroid Cinema, Chat OS Pop, Camera Stack, and Threshold Glitch.',
          },
        ],
      },
      {
        id: 'kamera-beat-ketik',
        num: '05',
        title: 'Per-Word Camera, Beat Mode & Typing Animation',
        summary:
          'Control camera tracking behavior, typing reveal style, and beat reactivity.',
        points: [
          {
            label: 'Line vs Per-Word Camera',
            detail:
              'Line mode keeps full sentences framed smoothly. Per-Word mode tracks each active word with dynamic zoom and pan.',
          },
          {
            label: 'Flow vs Word-by-Word Typing Mode',
            detail:
              'In the Inspector panel, Word-by-Word Typing is an optional toggle (defaults to smooth Flow). Turn it on to reveal characters per word in sync with vocal timing.',
          },
          {
            label: 'Beat Mode: Audio / BPM / None',
            detail:
              'Audio reads live bass transients from your MP3, BPM drives steady clock pulses, and None removes beat kicks for calm motion.',
          },
          {
            label: 'Canvas Aspect Ratios',
            detail:
              'Switch between 9:16 (Reels/TikTok/Shorts), 16:9 (YouTube/Widescreen), and 1:1 (Square) directly above the canvas.',
          },
        ],
      },
      {
        id: 'background-layer',
        num: '06',
        title: 'Universal Background (Video, GIF, PNG, JPG) & Layers',
        summary:
          'Every one of the 27 templates accepts custom background media plus extra overlay layers.',
        points: [
          {
            label: 'Custom Background on Every Template',
            detail:
              'Upload MP4, WebM, animated GIF (fully animated in preview and export), PNG, or JPG as your background from the left panel or the Background layer in Inspector.',
          },
          {
            label: 'Persists Across Template Switches',
            detail:
              'Your custom background stays intact when browsing different templates. Presets such as Spotify, Code Rain, Dither, and Aurora automatically adjust translucency so your media shines through.',
          },
          {
            label: 'Blur, Dim & Playback Speed Controls',
            detail:
              'Fine-tune background blur, dim overlay for sharp lyric readability, playback speed for video/GIF loops, and beat zoom.',
          },
          {
            label: 'Overlay Assets & Audio Visualizer',
            detail:
              'Drag-and-drop images, GIFs, or videos straight onto the canvas, or add an Audio Visualizer layer (bars, wave, ring) and reorder layers freely.',
          },
        ],
      },
      {
        id: 'gizmo-timeline',
        num: '07',
        title: 'CapCut-Style Visual Controls (Canvas Gizmo & Layer Timeline)',
        summary:
          'Manipulate position, scale, rotation, crop framing, and layer duration directly with visual handles.',
        points: [
          {
            label: 'On-Canvas Transform Gizmo',
            detail:
              'Select any media or visualizer layer to drag with magnetic center snap guides, resize via 4 corner handles, rotate via the top handle (with 0°/45°/90° snap), or zoom with mouse wheel / two-finger pinch.',
          },
          {
            label: 'Visual Crop Mode',
            detail:
              'Switch the gizmo toolbar to Crop mode (rule-of-thirds overlay) to pan and zoom inside the frame and pick aspect masks (Original, 1:1, 4:5, 16:9, 9:16, or Circle).',
          },
          {
            label: 'Layer Duration Timeline Bars',
            detail:
              'Below the audio waveform, drag the left/right edges or center body of any layer bar to control exactly when each GIF, image, video, or visualizer enters and exits.',
          },
        ],
      },
      {
        id: 'export-video',
        num: '08',
        title: 'Exporting 1080p60 (MP4, MOV, MOV Alpha) & Device Tips',
        summary:
          'Videos render locally in your browser with zero forced watermarks.',
        points: [
          {
            label: 'MP4 (H.264 + AAC)',
            detail:
              'Best all-around format for TikTok, Instagram Reels, YouTube Shorts, Android, iPhone, and CapCut.',
          },
          {
            label: 'MOV Alpha (ProRes 4444 Transparent)',
            detail:
              'Ideal when you want transparent lyric overlays for CapCut Desktop, Premiere Pro, or After Effects (hide the Background layer before exporting).',
          },
          {
            label: 'Browser FFmpeg.wasm Notes',
            detail:
              'On your first MP4/MOV export on the hosted web app, the browser downloads FFmpeg.wasm (~25 MB) once and caches it. Keep the browser tab active and screen awake while recording and transcoding.',
          },
          {
            label: 'Mobile Tips (Android & iPhone)',
            detail:
              'On phones with tighter memory, 720p 30fps exports faster and more reliably than 1080p 60fps. Safari on iPhone records native H.264 MP4 directly.',
          },
        ],
      },
      {
        id: 'simpan-cloud',
        num: '09',
        title: 'Saving Projects (.JSON), Cloud Sync & Account',
        summary:
          'Use automatic local drafts, portable .JSON backups, or free cloud synchronization.',
        points: [
          {
            label: 'Local Autosave & .JSON Backups',
            detail:
              'Edits auto-save to browser localStorage. Click Save .JSON anytime to export a portable project file and reopen it via Open .JSON.',
          },
          {
            label: 'Free Cloud Projects (Supabase)',
            detail:
              'Sign in for free to store projects along with MP3 audio and media layers privately, and manage them in Dashboard (/dashboard). Fair free limits: up to 10 cloud projects, 20 MB max per audio file, and 25 MB max per media layer.',
          },
          {
            label: 'Forgot & Reset Password',
            detail:
              'Use the Forgot Password button inside the login modal to receive a reset email and set a new password directly in the app.',
          },
        ],
      },
    ],
    shortcutsTitle: 'Shortcuts & Quick Gestures',
    shortcuts: [
      { key: 'Space (while Tap Sync is active)', desc: 'Stamps the current audio time onto the next lyric line.' },
      { key: 'Mouse Wheel / 2-Finger Pinch', desc: 'Scales the currently selected canvas layer smoothly.' },
      { key: 'Drag Layer Toward Center', desc: 'Snaps cleanly to horizontal and vertical center guides.' },
      { key: 'Escape', desc: 'Closes the Login / Cloud Projects modal.' },
    ],
    troubleTitle: 'Troubleshooting',
    troubleItems: [
      {
        q: 'AI Transcribe asks for login or fails?',
        a: 'AI Transcribe requires a free signed-in account to prevent abuse. Sign in via the Cloud button and trim your clip to 15-30 seconds first for faster, cleaner results.',
      },
      {
        q: 'Export feels slow or stalls on a phone?',
        a: 'Keep your screen awake and the tab in foreground during export. For longer clips on mobile, switch to 720p 30fps to keep browser memory usage comfortable.',
      },
      {
        q: 'Lyrics feel slightly early or late against the song?',
        a: 'Use the -0.25s or +0.25s shift buttons in the Lyrics & Audio panel to nudge all lines together until locked to the vocal.',
      },
      {
        q: 'Custom background is too bright behind the lyrics?',
        a: 'Select the Background layer in Inspector and raise Dim plus a touch of Blur so the lyric text stays crisp and readable.',
      },
    ],
  },
};

export const DocsPage: React.FC<DocsPageProps> = ({
  theme,
  lang,
  user,
  onNavigate,
  onToggleTheme,
  onToggleLang,
  onOpenAuth,
}) => {
  const doc = DOCS_CONTENT[lang];
  const nav = UI_COPY[lang].nav;

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: SaasRoute) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <div className="saas-page-shell" data-theme={theme}>
      <SaasNavbar
        currentRoute="/docs"
        theme={theme}
        lang={lang}
        user={user}
        onNavigate={onNavigate}
        onToggleTheme={onToggleTheme}
        onToggleLang={onToggleLang}
        onOpenAuth={onOpenAuth}
      />

      <main id="main-content" className="saas-main saas-docs-main">
        <header className="saas-page-header">
          <div>
            <h1>{doc.heading}</h1>
            <p>{doc.sub}</p>
          </div>
          <a
            href="/editor"
            className="saas-btn-primary"
            onClick={(e) => handleLinkClick(e, '/editor')}
          >
            {doc.openStudio}
          </a>
        </header>

        <div className="saas-docs-layout">
          <aside className="saas-docs-toc" aria-label={doc.tocTitle}>
            <span className="saas-docs-toc-label">{doc.tocTitle}</span>
            <nav>
              <ol>
                {doc.sections.map((sec) => (
                  <li key={sec.id}>
                    <a href={`#${sec.id}`}>
                      <span className="saas-mono-spec">{sec.num}</span>
                      <span>{sec.title}</span>
                    </a>
                  </li>
                ))}
                <li>
                  <a href="#shortcuts">
                    <span className="saas-mono-spec">10</span>
                    <span>{doc.shortcutsTitle}</span>
                  </a>
                </li>
                <li>
                  <a href="#troubleshooting">
                    <span className="saas-mono-spec">11</span>
                    <span>{doc.troubleTitle}</span>
                  </a>
                </li>
              </ol>
            </nav>
          </aside>

          <div className="saas-docs-content">
            {doc.sections.map((sec) => (
              <section key={sec.id} id={sec.id} className="saas-doc-section">
                <div className="saas-doc-section-head">
                  <span className="saas-ledger-index">{sec.num}</span>
                  <h2>{sec.title}</h2>
                </div>
                <p className="saas-doc-summary">{sec.summary}</p>

                <dl className="saas-doc-points">
                  {sec.points.map((pt) => (
                    <div key={pt.label} className="saas-doc-point">
                      <dt>{pt.label}</dt>
                      <dd>{pt.detail}</dd>
                    </div>
                  ))}
                </dl>

                {sec.tip && <p className="saas-doc-tip">{sec.tip}</p>}
              </section>
            ))}

            <section id="shortcuts" className="saas-doc-section">
              <div className="saas-doc-section-head">
                <span className="saas-ledger-index">10</span>
                <h2>{doc.shortcutsTitle}</h2>
              </div>
              <div className="saas-doc-table-wrap">
                <table className="saas-doc-table">
                  <thead>
                    <tr>
                      <th>{lang === 'id' ? 'Tombol / Gestur' : 'Key / Gesture'}</th>
                      <th>{lang === 'id' ? 'Fungsi' : 'Action'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.shortcuts.map((row) => (
                      <tr key={row.key}>
                        <td>
                          <code>{row.key}</code>
                        </td>
                        <td>{row.desc}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section id="troubleshooting" className="saas-doc-section">
              <div className="saas-doc-section-head">
                <span className="saas-ledger-index">11</span>
                <h2>{doc.troubleTitle}</h2>
              </div>
              <dl className="saas-doc-points">
                {doc.troubleItems.map((item) => (
                  <div key={item.q} className="saas-doc-point">
                    <dt>{item.q}</dt>
                    <dd>{item.a}</dd>
                  </div>
                ))}
              </dl>
            </section>
          </div>
        </div>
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
            <a href="/dashboard" onClick={(e) => handleLinkClick(e, '/dashboard')}>
              {nav.dashboard}
            </a>
            <a href="/editor" onClick={(e) => handleLinkClick(e, '/editor')}>
              {nav.studioShort}
            </a>
            <a href="/privacy" onClick={(e) => handleLinkClick(e, '/privacy')}>
              {lang === 'id' ? 'Privasi' : 'Privacy'}
            </a>
            <a href="/terms" onClick={(e) => handleLinkClick(e, '/terms')}>
              {lang === 'id' ? 'Ketentuan' : 'Terms'}
            </a>
          </nav>
        </div>
      </footer>
    </div>
  );
};
