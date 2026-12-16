import type { VigilanceStatus } from '../types/analysis';

/**
 * Automatic Alert Manager (Web Audio API non-blocking synthesizer + cooldown).
 * Memastikan alarm suara dapat diatur volume & enable/disable tanpa memblokir UI thread.
 */
class DrowsinessAlertAudio {
  private audioCtx: AudioContext | null = null;
  private lastPlayedAtMs = 0;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!Ctx) return null;
    if (!this.audioCtx) {
      this.audioCtx = new Ctx();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  /**
   * Memainkan bunyi alarm sesuai level ('WARNING' atau 'DROWSINESS_DETECTED')
   * dengan mekanisme cooldown agar tidak terus berulang.
   */
  public triggerSound(
    level: 'WARNING' | 'DROWSINESS_DETECTED',
    options: { enabled: boolean; volume: number; cooldownSec: number; force?: boolean }
  ): boolean {
    if (!options.enabled || options.volume <= 0.01) return false;

    const now = Date.now();
    if (!options.force && now - this.lastPlayedAtMs < options.cooldownSec * 1000) {
      return false;
    }

    const ctx = this.ensureContext();
    if (!ctx) return false;

    this.lastPlayedAtMs = now;
    const gainValue = Math.max(0.05, Math.min(0.95, options.volume)) * 0.35;

    const playBeep = (startOffset: number, freq: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = level === 'DROWSINESS_DETECTED' ? 'sawtooth' : 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + startOffset);

      gain.gain.setValueAtTime(0.001, ctx.currentTime + startOffset);
      gain.gain.exponentialRampToValueAtTime(gainValue, ctx.currentTime + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        ctx.currentTime + startOffset + duration
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + startOffset);
      osc.stop(ctx.currentTime + startOffset + duration + 0.03);
    };

    if (level === 'DROWSINESS_DETECTED') {
      playBeep(0, 880, 0.18);
      playBeep(0.24, 1046, 0.18);
      playBeep(0.48, 880, 0.25);
    } else {
      playBeep(0, 660, 0.16);
      playBeep(0.22, 740, 0.16);
    }
    return true;
  }

  public resetCooldown() {
    this.lastPlayedAtMs = 0;
  }
}

export const alertAudioEngine = new DrowsinessAlertAudio();

export function getStatusNotificationMessage(status: VigilanceStatus): string {
  switch (status) {
    case 'DROWSINESS_DETECTED':
      return 'PERHATIAN! Sistem mendeteksi indikasi kantuk. Segera beristirahat di tempat yang aman.';
    case 'WARNING':
      return 'Peringatan: Terdapat indikasi awal kantuk.';
    case 'NO_FACE':
      return 'Wajah tidak terdeteksi — sistem menunda klasifikasi kantuk hingga wajah kembali terlihat.';
    default:
      return 'Kondisi pengguna terpantau normal.';
  }
}
