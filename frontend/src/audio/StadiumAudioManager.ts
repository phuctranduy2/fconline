export type AudioPriority = 1 | 2 | 3;

export interface CommentaryLine {
  speaker: 'BLV1' | 'BLV2' | 'PA';
  text: string;
  priority: AudioPriority;
}

export interface AudioManifest {
  version?: number;
  generatedAt?: string;
  basePath?: string;
  categories: Record<string, string[]>;
  players?: Record<string, Partial<Record<'calm' | 'excited' | 'scream', string>>>;
  transcripts?: Record<string, string>;
}

interface QueueItem {
  keys: string[];
  priority: AudioPriority;
  delayMs?: number;
  speaker: 'BLV1' | 'BLV2';
  subtitleText?: string;
}

const LOCAL_SFX_FALLBACK: Record<string, string> = {
  crowd_ambient: '/assets/audio/crowd_ambient.mp3',
  crowd_buildup: '/assets/audio/crowd_buildup.mp3',
  crowd_goal: '/assets/audio/crowd_goal.mp3',
  crowd_miss: '/assets/audio/crowd_miss.mp3',
  crowd_boo: '/assets/audio/crowd_boo.mp3',
  crowd_roar_short: '/assets/audio/crowd_roar_short.mp3',
  whistle_start: '/assets/audio/whistle_start.mp3',
  whistle_foul: '/assets/audio/whistle_foul.mp3',
  whistle_end: '/assets/audio/whistle_end.mp3',
};

let sharedUnlockedCtx: AudioContext | null = null;

export function resolveR2AudioBase(customBase?: string): string {
  if (customBase) return customBase.replace(/\/$/, '');
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const explicitAudioUrl = env.VITE_R2_AUDIO_URL?.trim();
  if (explicitAudioUrl) return explicitAudioUrl.replace(/\/$/, '');
  const publicBase = env.VITE_R2_PUBLIC_URL?.trim();
  if (publicBase) {
    const clean = publicBase.replace(/\/$/, '');
    return clean.endsWith('/audio') ? clean : `${clean}/audio`;
  }
  return '/r2/audio';
}

export function slugifyPlayerName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * Hệ thống âm thanh SVĐ chuẩn Web Audio API (4 kênh + 2 BLV Priority Queue + Loa sân PA):
 * - crowdBus (0.4 -> 0.15 Audio Ducking khi BLV nói)
 * - commentaryBus (1.0, Priority Queue 3 > 2 > 1, BLV 1 + BLV 2 trễ 300ms tỷ lệ 55%)
 * - paBus (0.75): Source -> Bandpass(1200Hz, Q=1.5) -> Delay(0.14s, feedback 0.3)
 * - sfxBus (0.85): Còi trọng tài, tiếng sút bóng (không bị ducking)
 */
export class StadiumAudioManager {
  private ctx: AudioContext;
  private buffers = new Map<string, AudioBuffer>();
  private manifest: AudioManifest | null = null;

  // 4 kênh âm thanh chính
  private crowdBus: GainNode;
  private commentaryBus: GainNode;
  private paBus: GainNode;
  private sfxBus: GainNode;

  // Node hiệu ứng loa sân
  private paFilter: BiquadFilterNode;
  private paDelay: DelayNode;
  private paFeedback: GainNode;

  // Trạng thái phát
  private ambientSource: AudioBufferSourceNode | null = null;
  private activeBlvSources: AudioBufferSourceNode[] = [];
  private activeQueueWaitResolve: (() => void) | null = null;
  private activeQueueCancelTimer: number | null = null;
  private currentPriority: AudioPriority = 1;
  private isBlvSpeaking = false;
  private queue: QueueItem[] = [];
  private awaySilenceUntil = 0;
  private timers = new Set<number>();
  private disposed = false;
  private onSubtitle?: (line: CommentaryLine) => void;

  /** Mở khóa sẵn AudioContext ngay khi người chơi bấm nút Bắt đầu trận đấu. */
  static async unlock(): Promise<AudioContext | null> {
    if (typeof window === 'undefined') return null;
    if (!sharedUnlockedCtx || sharedUnlockedCtx.state === 'closed') {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      sharedUnlockedCtx = new AC();
    }
    if (sharedUnlockedCtx.state === 'suspended') {
      await sharedUnlockedCtx.resume();
    }
    return sharedUnlockedCtx;
  }

  /** Alias giữ tương thích cho thao tác user gesture. */
  static async unlockOnGesture(): Promise<AudioContext | null> {
    return StadiumAudioManager.unlock();
  }

  constructor(opts?: { onSubtitle?: (line: CommentaryLine) => void }) {
    this.onSubtitle = opts?.onSubtitle;
    const AC =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (sharedUnlockedCtx && sharedUnlockedCtx.state !== 'closed') {
      this.ctx = sharedUnlockedCtx;
      sharedUnlockedCtx = null;
    } else {
      this.ctx = new AC();
    }

    this.crowdBus = this.ctx.createGain();
    this.crowdBus.gain.value = 0.4;
    this.crowdBus.connect(this.ctx.destination);

    this.commentaryBus = this.ctx.createGain();
    this.commentaryBus.gain.value = 1.0;
    this.commentaryBus.connect(this.ctx.destination);

    this.sfxBus = this.ctx.createGain();
    this.sfxBus.gain.value = 0.85;
    this.sfxBus.connect(this.ctx.destination);

    // Dựng mạch lọc loa phát thanh sân vận động (Bandpass 1200Hz Q=1.5 + Delay 0.14s feedback 0.3)
    this.paBus = this.ctx.createGain();
    this.paBus.gain.value = 0.75;

    this.paFilter = this.ctx.createBiquadFilter();
    this.paFilter.type = 'bandpass';
    this.paFilter.frequency.value = 1200;
    this.paFilter.Q.value = 1.5;

    this.paDelay = this.ctx.createDelay(1.0);
    this.paDelay.delayTime.value = 0.14;

    this.paFeedback = this.ctx.createGain();
    this.paFeedback.gain.value = 0.3;

    this.paFilter.connect(this.paBus);
    this.paFilter.connect(this.paDelay);
    this.paDelay.connect(this.paFeedback);
    this.paFeedback.connect(this.paDelay);
    this.paDelay.connect(this.paBus);
    this.paBus.connect(this.ctx.destination);
  }

  async unlock(): Promise<void> {
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  /** Tự động fetch `manifest.json` từ R2 (không dùng cache cũ để luôn nhận bản mới nhất). */
  async fetchManifest(audioBaseUrl?: string): Promise<AudioManifest | null> {
    const audioBase = resolveR2AudioBase(audioBaseUrl);
    try {
      const res = await fetch(`${audioBase}/manifest.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return null;
      const ct = res.headers.get('content-type') || '';
      if (ct.includes('text/html')) return null;
      const data = (await res.json()) as AudioManifest;
      if (data && typeof data === 'object' && data.categories) {
        this.manifest = data;
        return data;
      }
      return null;
    } catch {
      return null;
    }
  }

  getManifest(): AudioManifest | null {
    return this.manifest;
  }

  getCategoryKeys(category: string): string[] {
    return this.manifest?.categories?.[category] ?? [];
  }

  getTranscript(key: string): string | undefined {
    return this.manifest?.transcripts?.[key];
  }

  /**
   * Fetch `manifest.json` từ R2, gom đủ 9 SFX + các danh mục BLV + 22 cầu thủ trong trận,
   * và preload toàn bộ trước khi Kick-off.
   */
  async preloadFromManifest(opts?: {
    audioBaseUrl?: string;
    players?: Array<{ id: number; name: string; audio_url?: string | null }>;
    extraFileMap?: Record<string, string>;
    maxPerCategory?: number;
  }): Promise<AudioManifest | null> {
    const audioBase = resolveR2AudioBase(opts?.audioBaseUrl);
    const manifest = await this.fetchManifest(audioBase);
    const fileMap: Record<string, string> = {};

    // 1. Luôn đảm bảo 9 SFX nền (ưu tiên R2, tự fallback /assets/audio/* khi offline)
    for (const [sfxKey, localUrl] of Object.entries(LOCAL_SFX_FALLBACK)) {
      fileMap[sfxKey] = `${audioBase}/sfx/${sfxKey}.mp3`;
      if (!fileMap[sfxKey]) fileMap[sfxKey] = localUrl;
    }

    if (manifest) {
      const verSuffix = manifest.generatedAt ? `?v=${encodeURIComponent(manifest.generatedAt)}` : '';
      const limit = opts?.maxPerCategory ?? 20;
      for (const [, paths] of Object.entries(manifest.categories)) {
        if (!Array.isArray(paths)) continue;
        for (const relPath of paths.slice(0, limit)) {
          fileMap[relPath] = `${audioBase}/${relPath.replace(/^\//, '')}${verSuffix}`;
        }
      }

      // Map động đúng 22 cầu thủ thi đấu
      if (manifest.players && Array.isArray(opts?.players)) {
        for (const p of opts.players.slice(0, 22)) {
          const fullSlug = slugifyPlayerName(p.name);
          const lastSlug = slugifyPlayerName(p.name.split(/\s+/).pop() || p.name);
          const urlSlug = p.audio_url
            ? slugifyPlayerName((p.audio_url.split('/').pop() || '').replace(/\.mp3$/i, ''))
            : '';

          const entry =
            manifest.players[fullSlug] ??
            (urlSlug ? manifest.players[urlSlug] : undefined) ??
            manifest.players[lastSlug];
          if (!entry) continue;

          const calmRel = entry.calm ?? entry.excited ?? entry.scream;
          const excitedRel = entry.excited ?? entry.calm ?? entry.scream;
          const screamRel = entry.scream ?? entry.excited ?? entry.calm;

          if (excitedRel) fileMap[`player_${p.id}`] = `${audioBase}/${excitedRel.replace(/^\//, '')}${verSuffix}`;
          if (calmRel) fileMap[`player_${p.id}_calm`] = `${audioBase}/${calmRel.replace(/^\//, '')}${verSuffix}`;
          if (excitedRel) fileMap[`player_${p.id}_excited`] = `${audioBase}/${excitedRel.replace(/^\//, '')}${verSuffix}`;
          if (screamRel) fileMap[`player_${p.id}_scream`] = `${audioBase}/${screamRel.replace(/^\//, '')}${verSuffix}`;
        }
      }
    }

    // 3. Nếu đã có manifest.json từ R2, chỉ lấy thêm chant đội bóng từ extraFileMap
    // để tránh xung đột với các file BLV/TTS cũ (VieNeu-TTS / Gemini) còn sót trên R2.
    if (opts?.extraFileMap) {
      for (const [key, url] of Object.entries(opts.extraFileMap)) {
        if (manifest && key !== 'chant_home' && key !== 'chant_away') continue;
        if (!fileMap[key]) fileMap[key] = url;
      }
    }

    await this.preload(fileMap);
    return manifest;
  }

  /** Lazy Load các buffer trước trận với giới hạn đồng thời để không nghẽn mạng. */
  async preload(fileMap: Record<string, string>, concurrency = 10): Promise<void> {
    const entries = Object.entries(fileMap).filter(([key]) => !this.buffers.has(key));
    if (entries.length === 0) return;

    let cursor = 0;
    const worker = async () => {
      while (cursor < entries.length && !this.disposed) {
        const idx = cursor++;
        const [key, url] = entries[idx];
        const candidates = LOCAL_SFX_FALLBACK[key] ? [url, LOCAL_SFX_FALLBACK[key]] : [url];
        for (const candidate of candidates) {
          try {
            const res = await fetch(candidate);
            if (!res.ok) continue;
            const ct = res.headers.get('content-type') || '';
            if (ct.includes('text/html')) continue;
            const arrayBuf = await res.arrayBuffer();
            const audioBuf = await this.ctx.decodeAudioData(arrayBuf);
            this.buffers.set(key, audioBuf);
            break;
          } catch {
            // Try fallback or ignore optional voice clips not yet uploaded to R2
          }
        }
      }
    };

    const workers = Array.from({ length: Math.min(concurrency, entries.length) }, () => worker());
    await Promise.all(workers);
  }

  /** Bật tiếng khán giả nền (loop). */
  startAmbient(): void {
    const buf = this.buffers.get('crowd_ambient');
    if (!buf || this.ambientSource || this.disposed) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.connect(this.crowdBus);
    src.start();
    this.ambientSource = src;
  }

  /** Tăng độ căng thẳng khán giả theo khoảng cách bóng đến khung thành (< 25m). */
  updateCrowdTension(distanceToGoal: number): void {
    if (!this.ambientSource || this.isBlvSpeaking || performance.now() < this.awaySilenceUntil) return;
    const tension = Math.max(0, Math.min(1, (25 - distanceToGoal) / 25));
    const targetGain = 0.35 + tension * 0.3;
    const targetRate = 1.0 + tension * 0.08;

    this.crowdBus.gain.setTargetAtTime(targetGain, this.ctx.currentTime, 0.2);
    this.ambientSource.playbackRate.setTargetAtTime(targetRate, this.ctx.currentTime, 0.2);
  }

  hasBuffer(key: string): boolean {
    return this.buffers.has(key);
  }

  private pickBufferedFromCategory(category: string, fallbackKey: string): string {
    const candidates = this.getCategoryKeys(category).filter((k) => this.buffers.has(k));
    if (candidates.length > 0) {
      return candidates[Math.floor(Math.random() * candidates.length)];
    }
    return fallbackKey;
  }

  private stopActiveCommentary(): void {
    if (this.activeQueueCancelTimer !== null) {
      clearTimeout(this.activeQueueCancelTimer);
      this.timers.delete(this.activeQueueCancelTimer);
      this.activeQueueCancelTimer = null;
    }
    for (const src of this.activeBlvSources) {
      try {
        src.stop();
      } catch {
        // Ignore already stopped
      }
    }
    this.activeBlvSources = [];
    const resolve = this.activeQueueWaitResolve;
    this.activeQueueWaitResolve = null;
    resolve?.();
  }

  /** Đẩy câu bình luận vào hàng đợi ưu tiên (Cấp 3 > Cấp 2 > Cấp 1). */
  enqueueCommentary(
    keys: string[],
    priority: AudioPriority,
    delayMs = 0,
    speaker: 'BLV1' | 'BLV2' = priority === 1 ? 'BLV2' : 'BLV1',
    subtitleText?: string,
  ): void {
    if (this.disposed) return;
    if (this.isBlvSpeaking) {
      if (priority > this.currentPriority || priority === 3) {
        this.queue = [];
        this.stopActiveCommentary();
      } else if (priority === 1 || priority <= this.currentPriority) {
        if (priority === 1 || this.currentPriority === 3) return;
      }
    }
    this.queue.push({ keys, priority, delayMs, speaker, subtitleText });
    if (!this.isBlvSpeaking) void this.processQueue();
  }

  private async processQueue(): Promise<void> {
    if (this.disposed) return;
    const next = this.queue.shift();
    if (!next) {
      this.isBlvSpeaking = false;
      this.setAudioDucking(false);
      return;
    }

    this.isBlvSpeaking = true;
    this.currentPriority = next.priority;
    this.setAudioDucking(true);

    if (next.delayMs) {
      let interrupted = false;
      await new Promise<void>((r) => {
        this.activeQueueWaitResolve = () => {
          interrupted = true;
          r();
        };
        const id = window.setTimeout(() => {
          this.timers.delete(id);
          this.activeQueueCancelTimer = null;
          if (this.activeQueueWaitResolve) this.activeQueueWaitResolve = null;
          r();
        }, next.delayMs);
        this.activeQueueCancelTimer = id;
        this.timers.add(id);
      });
      if (interrupted && this.disposed) return;
      if (interrupted) {
        void this.processQueue();
        return;
      }
    }
    if (this.disposed) return;

    if (next.subtitleText) {
      this.onSubtitle?.({ speaker: next.speaker, text: next.subtitleText, priority: next.priority });
    }

    const buffersToPlay = next.keys
      .map((k) => this.buffers.get(k))
      .filter((b): b is AudioBuffer => Boolean(b));

    if (buffersToPlay.length > 0) {
      // Ghép câu gối đầu chính xác theo AudioContext clock (overlap 0.07s)
      await this.playStitchedAsync(buffersToPlay, this.commentaryBus, true, 0.07);
    } else {
      await new Promise<void>((r) => {
        this.activeQueueWaitResolve = r;
        const id = window.setTimeout(() => {
          this.timers.delete(id);
          this.activeQueueCancelTimer = null;
          this.activeQueueWaitResolve = null;
          r();
        }, 900);
        this.activeQueueCancelTimer = id;
        this.timers.add(id);
      });
    }

    void this.processQueue();
  }

  /** Audio Ducking: hạ nhỏ tiếng khán giả xuống 0.15 trong ~0.2s khi BLV nói, trả về 0.4 khi xong. */
  private setAudioDucking(duck: boolean): void {
    if (performance.now() < this.awaySilenceUntil) return;
    const target = duck ? 0.15 : 0.4;
    this.crowdBus.gain.setTargetAtTime(target, this.ctx.currentTime, 0.2);
  }

  private schedule(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      this.timers.delete(id);
      if (!this.disposed) fn();
    }, ms);
    this.timers.add(id);
  }

  /** Phát chuỗi sự kiện Ghi bàn (Phân biệt Sân nhà vs Sân khách). */
  triggerGoalSequence(
    playerKey: string,
    isHomeGoal: boolean,
    homeChantKey?: string,
    scorerName?: string,
    goalClipOverride?: string,
    blv2ClipOverride?: string,
    subtitleOverride?: string,
  ): void {
    const goalClip =
      goalClipOverride ??
      this.pickBufferedFromCategory('goal', Math.random() < 0.5 ? 'blv1_goal_1' : 'blv1_goal_2');
    const transcriptSub = this.getTranscript(goalClip);
    this.enqueueCommentary(
      [playerKey, goalClip],
      3,
      0,
      'BLV1',
      subtitleOverride ?? transcriptSub ?? `VÀOOOOOO! ${scorerName ?? 'Siêu sao'} lập công!`,
    );

    if (isHomeGoal) {
      this.playOneShot('crowd_goal', this.crowdBus, 1.0);

      // 2.5s sau bật Chant đội nhà
      if (homeChantKey) {
        this.schedule(() => this.playOneShot(homeChantKey, this.crowdBus, 0.8), 2500);
      }

      // 4.0s sau bật Loa sân (paFilter) đọc pa_goal_for -> playerKey (gối đầu) -> crowd_roar_short
      this.schedule(async () => {
        this.onSubtitle?.({
          speaker: 'PA',
          text: `[LOA SÂN] Bàn thắng cho đội nhà: ${(scorerName ?? playerKey).toUpperCase()}!`,
          priority: 3,
        });
        const intro = this.buffers.get('pa_goal_for');
        const player =
          this.buffers.get(playerKey) ??
          this.buffers.get(playerKey.replace(/_(scream|excited|calm)$/, '_calm'));
        const paClips = [intro, player].filter((b): b is AudioBuffer => Boolean(b));
        if (paClips.length > 0) {
          await this.playStitchedAsync(paClips, this.paFilter, false, 0.06);
        }
        this.playOneShot('crowd_roar_short', this.crowdBus, 0.9);
      }, 4000);
    } else {
      // Sân khách ghi bàn: im lặng ~1s (0.05 gain) rồi la ó + tiếng reo nhỏ 25%, không chant/loa sân
      this.awaySilenceUntil = performance.now() + 950;
      this.crowdBus.gain.setTargetAtTime(0.05, this.ctx.currentTime, 0.08);
      this.schedule(() => {
        this.crowdBus.gain.setTargetAtTime(0.4, this.ctx.currentTime, 0.15);
        this.playOneShot('crowd_boo', this.crowdBus, 0.7);
        this.playOneShot('crowd_goal', this.crowdBus, 0.25);
      }, 1000);
    }

    // 6.5s sau BLV 2 phân tích (tỷ lệ 55%, trễ 300ms)
    if (Math.random() < 0.55) {
      this.schedule(() => {
        const afterGoalKey =
          blv2ClipOverride ?? this.pickBufferedFromCategory('after_goal', 'blv2_after_goal_1');
        this.enqueueCommentary(
          [afterGoalKey],
          1,
          300,
          'BLV2',
          this.getTranscript(afterGoalKey) ?? '[BLV 2] Hàng thủ đã đứng sai vị trí hoàn toàn...',
        );
      }, 6500);
    }
  }

  triggerNearMissSequence(
    playerKey: string,
    playerName: string,
    minute: number,
    homeTrailing: boolean,
    missClipOverride?: string,
  ): void {
    if (Math.random() < 0.75) {
      const key =
        missClipOverride ??
        this.pickBufferedFromCategory('miss', 'blv2_after_miss_1');
      const txt =
        this.getTranscript(key) ??
        (minute > 80 && homeTrailing
          ? '[BLV 2] Thời gian không còn nhiều, họ buộc phải dâng cao...'
          : `[BLV 2] Quá đáng tiếc cho ${playerName}, chỉ thiếu chút chính xác!`);
      const speaker: 'BLV1' | 'BLV2' = key.startsWith('blv1/') ? 'BLV1' : 'BLV2';
      this.enqueueCommentary([playerKey, key], speaker === 'BLV1' ? 2 : 1, 250, speaker, txt);
    }
  }

  playOneShot(key: string, destination: AudioNode = this.sfxBus, volume = 1.0): void {
    const buf = this.buffers.get(key);
    if (!buf || this.disposed) return;
    const src = this.ctx.createBufferSource();
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.buffer = buf;
    src.connect(gain);
    gain.connect(destination);
    src.start();
  }

  /**
   * Lên lịch chuỗi AudioBuffer gối đầu chính xác theo đồng hồ Web Audio API:
   * nextStartTime = startTime + buffer.duration - overlapSec (mặc định 0.07s).
   */
  private playStitchedAsync(
    buffers: AudioBuffer[],
    dest: AudioNode,
    isBlv: boolean,
    overlapSec = 0.07,
  ): Promise<void> {
    return new Promise((resolve) => {
      if (this.disposed || buffers.length === 0) {
        resolve();
        return;
      }
      let nextStartTime = this.ctx.currentTime + 0.01;
      const nodes: AudioBufferSourceNode[] = [];

      if (isBlv) {
        this.activeQueueWaitResolve = () => {
          this.activeBlvSources = [];
          resolve();
        };
      }

      buffers.forEach((buf, idx) => {
        const src = this.ctx.createBufferSource();
        src.buffer = buf;
        src.connect(dest);
        const startAt = nextStartTime;
        // Bảo toàn không bao giờ lùi thời gian nếu clip cực ngắn
        const stepAdvance = Math.max(0.08, buf.duration - overlapSec);
        nextStartTime = startAt + stepAdvance;

        if (idx === buffers.length - 1) {
          src.onended = () => {
            if (isBlv) {
              this.activeBlvSources = [];
              this.activeQueueWaitResolve = null;
            }
            resolve();
          };
        }
        nodes.push(src);
        src.start(startAt);
      });

      if (isBlv) {
        this.activeBlvSources = nodes;
      }
    });
  }

  dispose(): void {
    this.disposed = true;
    for (const id of this.timers) clearTimeout(id);
    this.timers.clear();
    this.queue = [];
    try {
      this.ambientSource?.stop();
    } catch {
      // Ignore
    }
    this.stopActiveCommentary();
    this.crowdBus.disconnect();
    this.commentaryBus.disconnect();
    this.paBus.disconnect();
    this.sfxBus.disconnect();
  }
}
