# Panduan Deploy Render Server KineticMotion di InstaBox (Debian 13 + FFmpeg 7.1.5)

Arsitektur:
- **Frontend (Vercel `https://kinetic.web.id`)**: Mengirim metadata proyek ke Vercel proxy (`/api/render?action=create`), yang meneruskan ke InstaBox dengan `INSTABOX_API_KEY` (tidak pernah masuk kode frontend).
- **Render Worker (InstaBox)**: Menjalankan headless Chromium via Playwright pada rute `/__render` secara deterministik (tanpa `requestAnimationFrame` / `MediaRecorder`), lalu mengalirkan frame RGBA mentah langsung ke native FFmpeg (`/data/renders`).

## 1. Persiapan Server InstaBox (Debian 13)

Gunakan **Node.js 20 atau lebih baru** agar kompatibel dengan Playwright.

```bash
# 1. Pastikan FFmpeg 7.1.5 native terpasang
ffmpeg -version

# 2. Buat direktori persisten /data/renders
sudo mkdir -p /data/renders
sudo chown -R $USER:$USER /data/renders

# 3. Install dependencies & Chromium headless untuk Playwright
npm install
npx playwright install chromium
sudo npx playwright install-deps chromium

# 4. Build bundle frontend yang juga dipakai worker /__render
npm run build
```

## 2. Environment Variables di InstaBox

```env
PORT=3000
RENDER_DATA_DIR=/data/renders
INSTABOX_API_KEY=ganti-dengan-secret-acak-panjang-64-karakter
INSTABOX_TOKEN_SECRET=ganti-dengan-secret-token-berbeda-64-karakter
ALLOWED_ORIGINS=https://kinetic.web.id,https://www.kinetic.web.id
MAX_CONCURRENT_RENDERS=1
MAX_QUEUE_SIZE=12
RENDER_TIMEOUT_MS=600000
```

Jalankan server:
```bash
node server.mjs
```

Cek status health:
```bash
curl -s http://localhost:3000/api/health
```
Pastikan `"serverRender": true` dan `"ffmpeg": true`.

## 3. Environment Variables di Vercel (`https://kinetic.web.id`)

Tambahkan di **Project Settings -> Environment Variables** (bukan `VITE_`!):
- `INSTABOX_RENDER_URL=https://render.kinetic.web.id` (arahkan subdomain ini ke InstaBox dengan HTTPS)
- `INSTABOX_API_KEY=<sama persis dengan INSTABOX_API_KEY di InstaBox>`
