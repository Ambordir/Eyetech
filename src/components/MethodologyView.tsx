import React from 'react';
import {
  ArrowRight,
  BookOpen,
  Compass,
  Cpu,
  Database,
  Eye,
  FileText,
  Layers,
  Lock,
  ShieldCheck,
  Smile,
} from 'lucide-react';

export const MethodologyView: React.FC = () => {
  const pipelineSteps = [
    {
      step: '01',
      title: 'Video / Live Camera',
      desc: 'Input video digital (MP4/AVI/MOV/WebM) atau streaming webcam real-time.',
      icon: <Layers className="w-5 h-5 text-blue-400" />,
    },
    {
      step: '02',
      title: 'Face Mesh & Validasi',
      desc: '478 landmark wajah 3D + validasi 9 kondisi wajah (cahaya, jarak, blur, multi-wajah).',
      icon: <Cpu className="w-5 h-5 text-blue-400" />,
    },
    {
      step: '03',
      title: 'EAR, MAR & Head Pose',
      desc: 'Kalkulasi EAR & MAR dengan EMA smoothing, Blink Detection, serta Pitch/Yaw/Roll.',
      icon: <Eye className="w-5 h-5 text-emerald-400" />,
    },
    {
      step: '04',
      title: 'PERCLOS & Klasifikasi',
      desc: 'Rolling PERCLOS + klasifikasi multi-indikator (Normal, Warning, Drowsiness Detected).',
      icon: <Smile className="w-5 h-5 text-amber-400" />,
    },
    {
      step: '05',
      title: 'Alert, SQLite & PDF',
      desc: 'Alarm suara cooldown, penyimpanan SQLite 7 tabel, 7 grafik, & Laporan PDF 4 halaman.',
      icon: <FileText className="w-5 h-5 text-violet-400" />,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Header Card */}
      <div className="rounded-3xl hero-aurora p-6 sm:p-7 space-y-3 bg-tech-grid">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/25 text-blue-300 text-xs font-semibold">
          <BookOpen className="w-3.5 h-3.5" />
          <span>Tentang EyeTech v2.0 &amp; Metodologi Computer Vision</span>
        </div>
        <h1 className="text-xl sm:text-2xl font-extrabold text-white">
          Rancang Bangun Sistem Deteksi Indikasi Kantuk Berbasis Computer Vision
          Menggunakan EAR, MAR, PERCLOS, dan Head Pose Estimation
        </h1>
        <p className="text-sm text-slate-400 leading-relaxed max-w-4xl">
          <strong className="text-blue-300">EyeTech</strong> menganalisis kondisi kelopak
          mata, bukaan mulut, frekuensi kedipan, dan orientasi kepala menggunakan{' '}
          <strong>MediaPipe Face Mesh (478 landmark 3D)</strong>. Sistem menggabungkan
          analisis temporal multi-indikator sehingga tidak menetapkan kantuk hanya dari
          satu kedipan, satu kali menguap, atau gerakan kepala sesaat.
        </p>
      </div>

      {/* Pipeline */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-bold text-white">
          Arsitektur Alur Pemrosesan (Computer Vision Pipeline)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          {pipelineSteps.map((p, idx) => (
            <div
              key={p.step}
              className="relative glass-card glass-card-hover rounded-xl p-4 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono font-bold text-blue-400">
                  TAHAP {p.step}
                </span>
                {p.icon}
              </div>
              <h3 className="text-sm font-bold text-white">{p.title}</h3>
              <p className="text-xs text-slate-400 leading-relaxed">{p.desc}</p>
              {idx < pipelineSteps.length - 1 && (
                <ArrowRight className="hidden md:block w-4 h-4 text-slate-600 absolute -right-3 top-1/2 -translate-y-1/2 z-10" />
              )}
            </div>
          ))}
        </div>
      </div>

      {/* EAR & MAR Formula Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Eye className="w-5 h-5 text-blue-400" />
              <span>Eye Aspect Ratio (EAR) &amp; Temporal Smoothing</span>
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              Soukupová &amp; Čech (2016)
            </span>
          </div>

          <div className="rounded-xl bg-slate-950 border border-white/[0.08] p-4 flex items-center justify-center">
            <svg viewBox="0 0 360 140" className="w-full max-w-sm h-32">
              <path
                d="M 45 70 Q 180 8 315 70 Q 180 132 45 70 Z"
                fill="rgba(34, 211, 238, 0.08)"
                stroke="#22d3ee"
                strokeWidth="2"
              />
              <line x1="45" y1="70" x2="315" y2="70" stroke="#94a3b8" strokeDasharray="4 4" strokeWidth="1.5" />
              <line x1="135" y1="38" x2="135" y2="102" stroke="#f43f5e" strokeWidth="2" />
              <line x1="225" y1="38" x2="225" y2="102" stroke="#f43f5e" strokeWidth="2" />
              {[
                { x: 45, y: 70, label: 'P1(33/362)', dx: -24, dy: 22 },
                { x: 135, y: 38, label: 'P2(160/385)', dx: -28, dy: -12 },
                { x: 225, y: 38, label: 'P3(158/387)', dx: -24, dy: -12 },
                { x: 315, y: 70, label: 'P4(133/263)', dx: -40, dy: 22 },
                { x: 225, y: 102, label: 'P5(153/373)', dx: -24, dy: 18 },
                { x: 135, y: 102, label: 'P6(144/380)', dx: -28, dy: 18 },
              ].map((pt) => (
                <g key={pt.label}>
                  <circle cx={pt.x} cy={pt.y} r="5" fill="#34d399" />
                  <text x={pt.x + pt.dx} y={pt.y + pt.dy} fill="#cbd5e1" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                    {pt.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          <div className="rounded-xl bg-[#0D1117]/95 border border-white/[0.08] p-3.5 font-mono text-xs text-blue-300 text-center">
            EAR = ( ||P2 − P6|| + ||P3 − P5|| ) / ( 2 × ||P1 − P4|| )
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            Diterapkan <strong>Exponential Moving Average (EMA)</strong> untuk meredam
            noise per-frame. Kedipan normal (0.08s–1.2s) dibedakan dari penutupan mata
            berkepanjangan (&ge;1.2s) dan dihitung laju kedipan per menit (BPM).
          </p>
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-white flex items-center gap-2">
              <Smile className="w-5 h-5 text-amber-400" />
              <span>Mouth Aspect Ratio (MAR) &amp; Head Pose</span>
            </h2>
            <span className="text-[11px] font-mono text-slate-400">
              8 Titik Bibir + 3D Pose Matrix
            </span>
          </div>

          <div className="rounded-xl bg-slate-950 border border-white/[0.08] p-4 flex items-center justify-center">
            <svg viewBox="0 0 360 140" className="w-full max-w-sm h-32">
              <path
                d="M 55 70 Q 180 6 305 70 Q 180 134 55 70 Z"
                fill="rgba(245, 158, 11, 0.08)"
                stroke="#f59e0b"
                strokeWidth="2"
              />
              <line x1="55" y1="70" x2="305" y2="70" stroke="#94a3b8" strokeDasharray="4 4" strokeWidth="1.5" />
              <line x1="125" y1="42" x2="125" y2="98" stroke="#38bdf8" strokeWidth="2" />
              <line x1="180" y1="30" x2="180" y2="110" stroke="#38bdf8" strokeWidth="2" />
              <line x1="235" y1="42" x2="235" y2="98" stroke="#38bdf8" strokeWidth="2" />
              {[
                { x: 55, y: 70, label: 'M1(78)', dx: -24, dy: 20 },
                { x: 125, y: 42, label: 'M2(81)', dx: -20, dy: -10 },
                { x: 180, y: 30, label: 'M3(13)', dx: -18, dy: -10 },
                { x: 235, y: 42, label: 'M4(311)', dx: -16, dy: -10 },
                { x: 305, y: 70, label: 'M5(308)', dx: -24, dy: 20 },
                { x: 235, y: 98, label: 'M6(402)', dx: -16, dy: 16 },
                { x: 180, y: 110, label: 'M7(14)', dx: -18, dy: 16 },
                { x: 125, y: 98, label: 'M8(178)', dx: -22, dy: 16 },
              ].map((pt) => (
                <g key={pt.label}>
                  <circle cx={pt.x} cy={pt.y} r="4.5" fill="#f59e0b" />
                  <text x={pt.x + pt.dx} y={pt.y + pt.dy} fill="#cbd5e1" fontSize="9.5" fontFamily="JetBrains Mono, monospace">
                    {pt.label}
                  </text>
                </g>
              ))}
            </svg>
          </div>

          <div className="rounded-xl bg-[#0D1117]/95 border border-white/[0.08] p-3.5 font-mono text-xs text-amber-300 text-center">
            MAR = ( ||M2−M8|| + ||M3−M7|| + ||M4−M6|| ) / ( 2 × ||M1−M5|| )
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            <Compass className="w-3.5 h-3.5 inline text-violet-400 mr-1" />
            <strong>Head Pose Estimation</strong> mengekstrak sudut <em>Pitch</em>{' '}
            (menunduk/mendongak), <em>Yaw</em> (menoleh), dan <em>Roll</em> (miring) dari
            matriks transformasi wajah 3D MediaPipe (setara OpenCV <code>solvePnP</code>).
          </p>
        </div>
      </div>

      {/* Security, Privacy & API Documentation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <span>Keamanan &amp; Privasi Data Pengguna</span>
          </h2>
          <ul className="space-y-2 text-xs text-slate-300 list-disc list-inside leading-relaxed">
            <li>
              <Lock className="w-3 h-3 inline text-emerald-400 mr-1" />
              Kamera hanya diaktifkan setelah pengguna menekan tombol <strong>Start Camera</strong>{' '}
              dan memberikan izin eksplisit pada browser.
            </li>
            <li>
              Seluruh inferensi MediaPipe Face Mesh berjalan lokal di browser (client-side
              WebAssembly/WebGL) — <strong>video mentah tidak pernah dikirim ke server</strong>.
            </li>
            <li>
              Validasi ketat format file (MP4/AVI/MOV/WebM) dan batas ukuran maksimum 500 MB.
            </li>
            <li>
              Pengguna memiliki kendali penuh untuk mengekspor atau menghapus seluruh riwayat
              sesi dari database lokal kapan saja.
            </li>
          </ul>
        </div>

        <div className="glass-panel rounded-2xl p-6 space-y-3">
          <h2 className="text-base font-bold text-white flex items-center gap-2">
            <Database className="w-5 h-5 text-blue-400" />
            <span>REST API Backend &amp; Skema SQLite</span>
          </h2>
          <div className="rounded-xl bg-slate-950 border border-white/[0.08] p-3.5 font-mono text-[11px] text-slate-300 space-y-1">
            <div><span className="text-emerald-400">GET</span>    /api/health &amp; /api/dashboard/stats</div>
            <div><span className="text-emerald-400">GET</span>    /api/sessions (?q, ?date, ?method)</div>
            <div><span className="text-blue-400">POST</span>   /api/sessions (Simpan sesi, frames, alerts)</div>
            <div><span className="text-rose-400">DELETE</span> /api/sessions/:id (Hapus sesi cascade)</div>
            <div><span className="text-amber-400">PUT</span>    /api/settings &amp; /api/calibration</div>
            <div><span className="text-blue-400">POST</span>   /api/evaluations (Data uji ground truth)</div>
          </div>
          <p className="text-[11px] text-slate-400">
            7 Tabel SQLite relasional: <code>sessions</code>, <code>detection_results</code>,{' '}
            <code>alerts</code>, <code>analytics</code>, <code>user_settings</code>,{' '}
            <code>calibration_data</code>, dan <code>evaluation_results</code>.
          </p>
        </div>
      </div>
    </div>
  );
};
