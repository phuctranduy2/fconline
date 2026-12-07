import { resolveR2AudioBase, StadiumAudioManager } from './StadiumAudioManager';

/**
 * Hệ thống âm thanh sảnh chờ (Lobby BGM + UI SFX):
 * - Tự động tải `${R2_AUDIO_BASE}/lobby_bgm.mp3` lặp nhẹ với fade-in / fade-out khi vào trận 3D.
 * - Tổng hợp tiếng hover tick & click swoosh siêu nhẹ bằng Web Audio API (không cần tải file SFX ngoài).
 */
class LobbyAudioController {
  private ctx: AudioContext | null = null;
  private bgmEl: HTMLAudioElement | null = null;
  private bgmTargetVol = 0.34;
  private bgmFadeTimer: number | null = null;
  private muted = false;
  private bgmAvailable = true;

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx || this.ctx.state === 'closed') {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  async unlock(): Promise<void> {
    await StadiumAudioManager.unlock();
    const ctx = this.ensureCtx();
    if (ctx && ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Ignore autoplay rejection
      }
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.bgmEl) {
      this.bgmEl.muted = mute;
      if (!mute && this.bgmEl.paused && this.bgmAvailable) {
        void this.bgmEl.play().catch(() => {});
      }
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  startBgm(fadeMs = 1400): void {
    if (typeof window === 'undefined' || !this.bgmAvailable) return;
    if (!this.bgmEl) {
      const url = `${resolveR2AudioBase()}/lobby_bgm.mp3`;
      const el = new Audio(url);
      el.loop = true;
      el.preload = 'auto';
      el.volume = 0;
      el.muted = this.muted;
      el.addEventListener('error', () => {
        this.bgmAvailable = false;
      });
      this.bgmEl = el;
    }

    if (this.bgmFadeTimer !== null) {
      window.clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = null;
    }

    this.bgmEl.muted = this.muted;
    this.bgmEl.volume = 0;
    void this.bgmEl
      .play()
      .then(() => {
        if (!this.bgmEl) return;
        const steps = 24;
        const stepMs = Math.max(20, Math.round(fadeMs / steps));
        let i = 0;
        this.bgmFadeTimer = window.setInterval(() => {
          i += 1;
          if (!this.bgmEl) return;
          this.bgmEl.volume = Math.min(this.bgmTargetVol, (this.bgmTargetVol * i) / steps);
          if (i >= steps && this.bgmFadeTimer !== null) {
            window.clearInterval(this.bgmFadeTimer);
            this.bgmFadeTimer = null;
          }
        }, stepMs);
      })
      .catch(() => {
        // File lobby_bgm.mp3 chưa có trên R2 hoặc bị chặn autoplay
      });
  }

  fadeOutBgm(fadeMs = 900): void {
    if (!this.bgmEl) return;
    if (this.bgmFadeTimer !== null) {
      window.clearInterval(this.bgmFadeTimer);
      this.bgmFadeTimer = null;
    }
    const startVol = this.bgmEl.volume;
    if (startVol <= 0.01) {
      this.bgmEl.pause();
      return;
    }
    const steps = 18;
    const stepMs = Math.max(20, Math.round(fadeMs / steps));
    let i = 0;
    this.bgmFadeTimer = window.setInterval(() => {
      i += 1;
      if (!this.bgmEl) return;
      this.bgmEl.volume = Math.max(0, startVol * (1 - i / steps));
      if (i >= steps) {
        this.bgmEl.pause();
        this.bgmEl.volume = 0;
        if (this.bgmFadeTimer !== null) {
          window.clearInterval(this.bgmFadeTimer);
          this.bgmFadeTimer = null;
        }
      }
    }, stepMs);
  }

  playHover(): void {
    if (this.muted) return;
    const ctx = this.ensureCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(1380, now + 0.025);
    gain.gain.setValueAtTime(0.03, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  playClick(): void {
    if (this.muted) return;
    const ctx = this.ensureCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.055);
    gain.gain.setValueAtTime(0.075, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  playConfirm(): void {
    if (this.muted) return;
    const ctx = this.ensureCtx();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 1046.5];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t = now + idx * 0.045;
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.06, t);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.15);
    });
  }
}

export const lobbyAudio = new LobbyAudioController();
