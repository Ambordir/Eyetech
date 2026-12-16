# EyeTech v2.0 — Sistem Deteksi Indikasi Kantuk Berbasis Computer Vision

Aplikasi pemantauan indikasi kantuk real-time dan video digital berbasis **MediaPipe Face Mesh (478 landmark)** dengan metrik **EAR** (*Eye Aspect Ratio*), **MAR** (*Mouth Aspect Ratio*), **Rolling PERCLOS**, **Blink Detection & BPM**, **3D Head Pose Estimation** (*Pitch/Yaw/Roll*), alarm otomatis, multi-profil subjek, database **SQLite** lokal, laporan **PDF 4 halaman**, modul evaluasi penelitian (*Confusion Matrix*), serta engine batch **Python OpenCV**.

---

## Arsitektur Proyek

```text
├── public/mediapipe/         # Model & WASM MediaPipe Face Landmarker (lokal/offline)
├── src/
│   ├── engine/               # Kalkulasi EAR/MAR/PERCLOS, Head Pose, Validasi Wajah, PDF, Demo
│   ├── components/           # Dashboard, Upload Video, Live Camera, 7 Grafik, History, Reports, Evaluation, Settings
│   ├── services/api.ts       # Klien REST API dengan fallback LocalStorage
│   └── types/analysis.ts     # Kontrak tipe data TypeScript
├── server/
│   ├── db.mjs                # Skema SQLite relasional (node:sqlite) + migrasi profil
│   └── index.mjs             # Server HTTP REST API + static serving folder dist/
├── python_engine/
│   ├── eyetech_cv.py         # Engine batch CLI Python (MediaPipe + OpenCV solvePnP + SciPy + ReportLab)
│   └── requirements.txt      # Dependensi Python
├── scripts/
│   ├── dev.mjs               # Menjalankan API & Frontend sekaligus
│   └── run-tests.mjs         # Runner unit & integrasi test
└── tests/
    ├── engine.test.ts        # Unit test algoritma CV & evaluasi
    └── api.test.mjs          # Integrasi test REST API & SQLite
```

---

## Prasyarat

- **Node.js v22+** (menggunakan `node:sqlite` dan `node:test` bawaan)
- **Python 3.9+** (opsional, hanya jika menjalankan `python_engine/eyetech_cv.py`)

---

## Cara Menjalankan

### 1. Instalasi Dependensi
```bash
npm install
```
*(Catatan Windows PowerShell: jika `npm` terblokir execution policy, gunakan `npm.cmd`)*

### 2. Menjalankan Mode Pengembangan (Full-Stack dalam 1 Perintah)
```bash
npm run dev:all
```
Atau jalankan di dua terminal terpisah:
- Terminal 1 (Backend API): `npm run server` → `http://127.0.0.1:3001`
- Terminal 2 (Frontend Vite): `npm run dev` → `http://localhost:5173`

### 3. Build & Menjalankan Mode Produksi
```bash
npm run build
npm start
```
Server produksi (`server/index.mjs`) akan melayani REST API sekaligus file statis dari `dist/` pada `http://127.0.0.1:3001`.

### 4. Menguji Aplikasi
```bash
npm run typecheck
npm test
```

---

## Mengaktifkan Akses Kamera via Jaringan LAN (HTTPS)
Browser modern membatasi `getUserMedia` hanya pada `http://localhost` atau `https://`. Untuk membuka **Live Camera** dari perangkat lain di jaringan lokal pada mode produksi (`npm run build && npm start`):
1. Siapkan sertifikat SSL lokal (mis. lewat `mkcert`).
2. Set environment `EYETECH_HTTPS_KEY` dan `EYETECH_HTTPS_CERT` (lihat `.env.example`).

---

## Menggunakan Python Batch Engine (Opsional)

```bash
pip install -r python_engine/requirements.txt
python python_engine/eyetech_cv.py \
  --video path/to/video.mp4 \
  --out hasil.json \
  --pdf laporan_python.pdf \
  --save-db server/eyetech.db
```
Opsi `--api http://127.0.0.1:3001/api/sessions` juga tersedia untuk mengirim hasil analisis Python langsung ke server API yang sedang berjalan.

Untuk menggunakan kalibrasi/threshold profil dari SQLite atau menjalankan evaluasi batch otomatis pada folder dataset (`normal/` dan `drowsy/`):
```bash
python python_engine/eyetech_cv.py \
  --video path/to/video.mp4 \
  --save-db server/eyetech.db \
  --profile default \
  --load-db-profile \
  --sample-fps 12

python python_engine/eyetech_cv.py \
  --batch-dir path/to/dataset \
  --condition "Pencahayaan Terang" \
  --save-db server/eyetech.db \
  --out batch_eval.json
```

---

## Ringkasan Endpoint REST API

- `GET /api/health` — Cek status server & jumlah sesi/profil
- `GET /api/dashboard/stats` — Statistik agregat dashboard (`?profileId=`)
- `GET / POST /api/profiles`, `DELETE /api/profiles/:id` — Manajemen profil pengemudi/subjek
- `GET / POST / DELETE /api/sessions` & `GET / DELETE /api/sessions/:id` — Manajemen sesi & detail frame/event/alert
- `GET / PUT /api/settings?profileId=` — Konfigurasi threshold per profil
- `GET / PUT / DELETE /api/calibration?profileId=` — Kalibrasi EAR, MAR & Head Pose per profil
- `GET / POST / DELETE /api/evaluations` — Sampel uji *Ground Truth* & metrik penelitian
