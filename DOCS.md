# KINETIC: Panduan Lengkap / Complete User Guide

Live Studio: **https://kinetic.web.id**  
Dokumentasi interaktif di web (mendukung tombol ganti bahasa `ID / EN` dan tema `Terang / Gelap`): **https://kinetic.web.id/docs**

---

## Bahasa Indonesia

### 1. Mulai Cepat (3 Menit Sampai Video Jadi)
1. Buka **https://kinetic.web.id/editor** atau pilih salah satu dari **27 template** di **https://kinetic.web.id/templates**.
2. Di panel kiri (**Lirik & Audio**), unggah file lagu (**MP3 / WAV**) atau klik tombol **Audio Demo** untuk langsung memuat beat 120 BPM bebas royalti.
3. Isi atau sinkronkan lirik (lewat **LRCLIB**, **AI Transcribe**, **Import .LRC**, **Bulk Paste**, atau **Tap Sync**).
4. Tekan tombol **Play** di bawah kanvas untuk pratinjau 60fps.
5. Buka bagian **Export** di panel kanan, pilih resolusi (`720p`/`1080p`), FPS (`30`/`60`), dan format (`MP4`/`MOV`/`MOV Alpha`), lalu klik **Mulai Export**.

### 2. Audio & Potong Reff (Waveform Trimmer)
- Klik **Potong Reff** di atas waveform untuk menampilkan handle **IN** (awal) dan **OUT** (akhir).
- Geser langsung handle di waveform, atau gunakan tombol cepat **Set Mulai**, **Set Selesai**, **15s**, **30s**, dan **Reset**.
- Klik badge mode klip di bar transport untuk berpindah antara **Lirik**, **Penuh**, atau **Kustom**.
- Untuk memotong lirik lagu penuh dari LRCLIB, gunakan tombol **Potong Reff** di panel daftar lirik (pilih baris awal -> baris akhir -> **Ambil Bagian Ini**; tersedia tombol **Urungkan Potong**).

### 3. Lirik, Timestamp & Sorotan Kata
- **Cari Lirik (LRCLIB)**: otomatis menebak judul dari nama file MP3 atau cari manual.
- **AI Transcribe (Per Kata)**: login gratis, aktifkan opsi potong rentang (`Potong Reff`), lalu jalankan transkripsi untuk mendapatkan timestamp kata per kata yang presisi.
- **Tap Sync**: aktifkan **Tap Sync**, putar lagu, lalu tekan tombol `Space` tiap kali baris lirik berikutnya masuk.
- **Sorotan Warna Aksen**: bungkus kata penting dengan tanda bintang, contoh: `under the *neon* lights`.
- **Geser Waktu**: gunakan `-0.25s` / `+0.25s` atau **Nolkan ke 0:00** jika waktu lirik agak cepat atau lambat.

### 4. 27 Template & 4 Kategori Gaya
- **Viral Ref (3)**: `Red Cursor Macro Code`, `Autocomplete Reflection`, `Fairy.js Vector Sketch`.
- **OpenMotion (6)**: `Echo Stack Type`, `Neon Outline Type`, `Shutter Bands`, `Corner Frames HUD`, `One-Bit Dither`, `Aurora Gradient`.
- **Coding & macOS (10)**: `Code Rain IDE`, `macOS VS Code`, `macOS Terminal Zsh`, `macOS Spotlight`, `macOS Finder Folders`, `Git Diff Commit`, `Neovim CRT Matrix`, `JSON API Stream`, `CI Build Runner`, `macOS Jupyter Cell`.
- **Spotify & Kinetic Editorial (8)**: `Spotify Camera Lyrics`, `Collage Whip-Pan`, `Pop-Punk Starburst`, `Swiss Kinetic`, `Polaroid Cinema`, `Chat OS Pop`, `Camera Stack`, `Threshold Glitch`.

### 5. Kamera, Beat & Mode Ketik Per Kata
- **Kamera `Kalimat` vs `Per Kata`**: pilih fokus satu baris penuh atau kamera zoom-pan mengikuti tiap kata vokal.
- **Animasi `Mengalir Biasa` vs `Ketik Per Kata`**: nyalakan mode ketik per kata opsional di panel Inspector.
- **Beat Mode**: `Audio` (deteksi dentuman bass asli MP3), `BPM` (detak konstan), atau `None` (tanpa beat zoom).

### 6. Background Universal & Kontrol Visual ala CapCut
- Semua 27 template mendukung **Background Video (MP4/WebM), GIF Animasi, PNG, dan JPG** yang tetap terjaga saat kamu berganti template, lengkap dengan slider **Blur**, **Dim**, **Playback Speed**, dan **Beat React**.
- **Gizmo Kanvas**: klik layer media untuk menggeser (dengan magnetic center snap), zoom lewat 4 sudut / scroll / pinch 2 jari, putar lewat gagang atas (snap `0°`/`45°`/`90°`), dan ganti ke mode **Crop** (`Original`, `1:1`, `4:5`, `16:9`, `9:16`, `Lingkaran`).
- **Durasi Layer di Timeline**: geser ujung kiri/kanan atau badan bar layer di bawah waveform untuk mengatur kapan aset muncul dan hilang.

### 7. Export, Penyimpanan & Batas Akun Gratis
- **MP4 (H.264 + AAC)** untuk TikTok/Reels/Shorts, **MOV**, dan **MOV Alpha (ProRes 4444 transparan)** untuk overlay di CapCut/Premiere/After Effects.
- **Autosave lokal** di browser, cadangan offline **Simpan .JSON / Buka .JSON**, serta **Cloud Projects gratis (Supabase)** dengan batas wajar: maks **10 proyek cloud**, audio maks **20 MB**, dan media layer maks **25 MB** per file.

---

## English

### 1. Quick Start (First Video in 3 Minutes)
1. Open **https://kinetic.web.id/editor** or choose any of the **27 templates** at **https://kinetic.web.id/templates**.
2. In the left panel (**Lyrics & Audio**), upload an **MP3 / WAV** file or click **Audio Demo** to load a built-in royalty-free 120 BPM beat immediately.
3. Add or sync lyrics via **LRCLIB Search**, **AI Transcribe**, **Import .LRC**, **Bulk Paste**, or **Tap Sync**.
4. Press **Play** beneath the canvas to preview 60fps motion in real time.
5. Open **Export** in the right panel, select resolution (`720p`/`1080p`), FPS (`30`/`60`), and format (`MP4`/`MOV`/`MOV Alpha`), then start rendering with zero watermarks.

### 2. Audio & Chorus Trimming
- Open the trim strip above the waveform to drag **IN** and **OUT** handles, or use **Set Start**, **Set End**, **15s**, **30s**, and **Reset**.
- Switch clip modes between **Lyrics**, **Full**, and **Custom** from the transport badge.
- Use the 2-click lyric cutter in the left panel to isolate a chorus from full-song LRCLIB lyrics (with built-in Undo).

### 3. Lyrics Sync & Word Emphasis
- **LRCLIB**: automatic filename track matching plus manual lyric search.
- **AI Transcribe**: sign in free, trim your clip to 15-30 seconds first, and transcribe with Groq Whisper for word-level timestamps.
- **Tap Sync**: enable Tap Sync, play the track, and tap `Space` on each incoming line.
- **Emphasis**: wrap words in asterisks (`under the *neon* lights`) to highlight them in the preset accent color.

### 4. Camera, Beat, Universal Backgrounds & CapCut-Style Gizmos
- Toggle **Line vs Per-Word Camera**, optional **Word-by-Word Typing**, and **Audio / BPM / None** beat modes.
- Swap backgrounds on all 27 templates using **MP4/WebM video, animated GIF, PNG, or JPG** with Blur, Dim, Playback Speed, and Beat React controls.
- Transform layers directly on canvas (drag with magnetic center snap, 4-corner scale, top rotate handle with `0°/45°/90°` snap, mouse wheel / pinch zoom, and visual **Crop** mode) and adjust layer start/end bars directly under the waveform.

### 5. Export & Free Cloud Limits
- Export **H.264 MP4**, **MOV**, or **ProRes 4444 MOV Alpha** (transparent background) directly in the browser.
- Projects auto-save locally, export/import via `.JSON`, and optionally sync to **Supabase Cloud** for free (fair limits: up to **10 cloud projects**, **20 MB** max audio, **25 MB** max per media file).
