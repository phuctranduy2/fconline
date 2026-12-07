import type { AudioPriority, StadiumAudioManager } from './StadiumAudioManager';

export type NameIntensity = 'calm' | 'excited' | 'scream';

export type CommentaryCategory =
  | 'pass'
  | 'shoot'
  | 'goal'
  | 'miss'
  | 'save'
  | 'tackle'
  | 'after_goal'
  | 'after_miss'
  | 'midfield';

export interface MatchContextState {
  playerGoals: Record<number, number>;
  gkSaves: Record<number, number>;
  matchMinute: number;
  homeScore: number;
  awayScore: number;
}

const LEGACY_BANKS: Record<CommentaryCategory, string[]> = {
  pass: ['blv1_pass_1', 'blv1_pass_2', 'blv1_pass_3', 'blv1_pass_4', 'blv1_pass_5'],
  shoot: ['blv1_shoot_1', 'blv1_shoot_2', 'blv1_shoot_3', 'blv1_shoot_4'],
  goal: ['blv1_goal_1', 'blv1_goal_2', 'blv1_goal_3', 'blv1_goal_4', 'blv1_goal_5'],
  miss: ['blv2_after_miss_1', 'blv2_after_miss_2', 'blv2_after_miss_3'],
  save: ['blv1_save_1', 'blv1_save_2', 'blv1_save_3'],
  tackle: ['blv1_tackle_1', 'blv1_tackle_2'],
  after_goal: ['blv2_after_goal_1', 'blv2_after_goal_2', 'blv2_after_goal_3'],
  after_miss: ['blv2_after_miss_1', 'blv2_after_miss_2', 'blv2_after_miss_3'],
  midfield: ['blv2_midfield_1', 'blv2_midfield_2'],
};

const GOAL_SUBTITLES: Record<string, string> = {
  blv1_brace: 'CÚ ĐÚP HOÀN HẢO!',
  blv1_hattrick: 'HAT-TRICK ĐẲNG CẤP!',
  blv1_late_winner: 'BÀN THẮNG VÀNG PHÚT CUỐI!',
  blv1_equalizer: 'BÀN GỠ HÒA QUÝ GIÁ!',
};

/**
 * Bộ điều phối bình luận theo chuẩn FC Online:
 * 1. Đọc danh sách clip động từ `manifest.json` (không hardcode tên file)
 * 2. Tên cầu thủ 3 sắc thái (calm / excited / scream + fallback)
 * 3. Shuffle Bag (pickRandomNoRepeat) chống lặp lại câu bình luận
 * 4. Global cooldown 2000ms cho tình huống Cấp 2; Cấp 3 được phép ngắt lời & bỏ qua cooldown
 * 5. MatchContext đếm bàn thắng (cú đúp, hat-trick, gỡ hòa, phút 85+) & số pha cứu thua (>= 3)
 */
export class CommentaryDirector {
  readonly globalCooldownMs = 4500;
  readonly shotCooldownMs = 2000;

  private audio: StadiumAudioManager;
  private bags = new Map<CommentaryCategory, string[]>();
  private lastPicked = new Map<CommentaryCategory, string>();
  private lastPriority2At = -Infinity;
  private lastShotAt = -Infinity;
  private lastGkHeroAt = -Infinity;

  readonly context: MatchContextState = {
    playerGoals: {},
    gkSaves: { 0: 0, 1: 0 },
    matchMinute: 0,
    homeScore: 0,
    awayScore: 0,
  };

  constructor(audio: StadiumAudioManager) {
    this.audio = audio;
  }

  syncMatchClock(matchMinute: number, homeScore: number, awayScore: number): void {
    this.context.matchMinute = matchMinute;
    this.context.homeScore = homeScore;
    this.context.awayScore = awayScore;
  }

  /** Lấy danh sách key động theo danh mục từ manifest.json (fallback về legacy nếu cần). */
  private resolvePool(category: CommentaryCategory): string[] {
    const manifestKeys = this.audio.getCategoryKeys(category).filter((k) => this.audio.hasBuffer(k));
    if (manifestKeys.length > 0) return manifestKeys;

    if (category === 'after_miss') {
      const missKeys = this.audio.getCategoryKeys('miss').filter((k) => this.audio.hasBuffer(k));
      if (missKeys.length > 0) return missKeys;
    }

    const legacy = LEGACY_BANKS[category];
    const availableLegacy = legacy.filter((k) => this.audio.hasBuffer(k));
    return availableLegacy.length > 0 ? availableLegacy : legacy;
  }

  /** Phát chuỗi chào đầu trận ngay sau tiếng còi khai cuộc từ manifest.json. */
  onMatchIntro(homeName: string, awayName: string): void {
    const manifestIntro = this.audio.getCategoryKeys('intro').filter((k) => this.audio.hasBuffer(k));
    let keys: string[];
    if (manifestIntro.length > 0) {
      const picked = manifestIntro[Math.floor(Math.random() * manifestIntro.length)];
      keys = [picked];
    } else {
      keys = ['intro_1', 'intro_2', 'intro_3', 'intro_4'].filter((k) => this.audio.hasBuffer(k));
    }
    if (keys.length === 0) return;
    const transcriptSub = this.audio.getTranscript(keys[0]);
    this.audio.enqueueCommentary(
      keys,
      2,
      250,
      'BLV1',
      transcriptSub ?? `Chào mừng đến với đại chiến ${homeName} vs ${awayName}!`,
    );
  }

  /** Xác định sắc thái giọng gọi tên theo vị trí bóng trên sân. */
  intensityForBallPosition(ballX: number, attackDir: number, pitchHalfLength: number): NameIntensity {
    const progress = (ballX * attackDir) / Math.max(1, pitchHalfLength);
    // Vùng 1/3 sân đối phương / vòng cấm -> excited; giữa sân/sân nhà -> calm
    return progress >= 0.35 ? 'excited' : 'calm';
  }

  /** Lấy key tên cầu thủ theo sắc thái, tự fallback về calm hoặc key gốc nếu thiếu. */
  resolvePlayerKey(playerId: number, intensity: NameIntensity): string {
    const base = `player_${playerId}`;
    const primary = `${base}_${intensity}`;
    if (this.audio.hasBuffer(primary)) return primary;
    if (intensity === 'scream') {
      const excited = `${base}_excited`;
      if (this.audio.hasBuffer(excited)) return excited;
    }
    const calm = `${base}_calm`;
    if (this.audio.hasBuffer(calm)) return calm;
    if (this.audio.hasBuffer(base)) return base;
    return calm;
  }

  /** Shuffle Bag: bốc ngẫu nhiên câu trong nhóm và không lặp lại 2 lần liên tiếp. */
  pickRandomNoRepeat(category: CommentaryCategory): string {
    const sourcePool = this.resolvePool(category);

    let bag = this.bags.get(category);
    if (!bag || bag.length === 0 || !bag.some((k) => sourcePool.includes(k))) {
      bag = [...sourcePool];
      for (let i = bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [bag[i], bag[j]] = [bag[j], bag[i]];
      }
      // Tránh lấy ngay câu vừa đọc ở chu kỳ trước làm câu đầu của túi mới
      const prev = this.lastPicked.get(category);
      if (prev && bag.length > 1 && bag[bag.length - 1] === prev) {
        [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
      }
      this.bags.set(category, bag);
    }

    const picked = bag.pop() ?? sourcePool[0];
    this.lastPicked.set(category, picked);
    return picked;
  }

  private canSpeakPriority2(): boolean {
    return performance.now() - this.lastPriority2At >= this.globalCooldownMs;
  }

  private markPriority2(): void {
    this.lastPriority2At = performance.now();
  }

  onPass(params: {
    playerId: number;
    playerName: string;
    intensity: NameIntensity;
    isSignificant: boolean;
  }): void {
    // Chống spam ban bật 1 chạm: chỉ đọc khi vượt tuyến/vào 1/3 sân đối phương & qua cooldown 4.5s
    if (!params.isSignificant || !this.canSpeakPriority2() || Math.random() > 0.5) return;
    this.markPriority2();
    const passClip = this.pickRandomNoRepeat('pass');
    const nameKey = this.resolvePlayerKey(params.playerId, params.intensity);
    const sub = this.audio.getTranscript(passClip) ?? `${params.playerName} mở bóng rất thoáng!`;
    // Ưu tiên gọi tên cầu thủ gọn gàng hoặc ghép câu chuyền ngắn
    const keys = Math.random() < 0.55 ? [nameKey] : [nameKey, passClip];
    this.audio.enqueueCommentary(keys, 2, 0, 'BLV1', sub);
  }

  onSteal(params: { playerId: number; playerName: string; intensity: NameIntensity }): void {
    if (!this.canSpeakPriority2() || Math.random() > 0.65) return;
    this.markPriority2();
    const nameKey = this.resolvePlayerKey(params.playerId, params.intensity);
    const tackleClip = this.pickRandomNoRepeat('tackle');
    const sub = this.audio.getTranscript(tackleClip) ?? `${params.playerName} cắt bóng xuất sắc!`;
    this.audio.enqueueCommentary([nameKey, tackleClip], 2, 0, 'BLV1', sub);
  }

  onShot(params: { playerId: number; playerName: string; finesse?: boolean }): void {
    // Cấp 3: ngắt câu Cấp 1/2 nhưng có cooldown 2s tránh spam bóng bật ra sút bồi liên tục
    if (performance.now() - this.lastShotAt < this.shotCooldownMs) return;
    this.lastShotAt = performance.now();
    this.markPriority2();
    const nameKey = this.resolvePlayerKey(params.playerId, 'scream');
    const shootClip = this.pickRandomNoRepeat('shoot');
    const sub =
      this.audio.getTranscript(shootClip) ??
      (params.finesse
        ? `${params.playerName} tung cú cứa lòng kỹ thuật!`
        : `${params.playerName} tung cú dứt điểm!`);
    this.audio.enqueueCommentary([nameKey, shootClip], 3, 0, 'BLV1', sub);
  }

  onSave(params: { keeperId: number; keeperName: string; keeperTeam: 0 | 1 }): void {
    // Cấp 3: thủ môn cứu thua luôn ưu tiên cao
    const saves = (this.context.gkSaves[params.keeperTeam] ?? 0) + 1;
    this.context.gkSaves[params.keeperTeam] = saves;

    const nameKey = this.resolvePlayerKey(params.keeperId, 'scream');
    const saveClip = this.pickRandomNoRepeat('save');
    const sub = this.audio.getTranscript(saveClip) ?? `${params.keeperName} bay người cứu thua xuất thần!`;
    this.audio.enqueueCommentary([nameKey, saveClip], 3, 0, 'BLV1', sub);

    if (saves >= 3 && performance.now() - this.lastGkHeroAt > 20000 && this.audio.hasBuffer('blv2_gk_hero')) {
      this.lastGkHeroAt = performance.now();
      this.audio.enqueueCommentary(
        ['blv2_gk_hero'],
        1,
        300,
        'BLV2',
        `[BLV 2] ${params.keeperName} đang hóa thần với ${saves} pha cứu thua đẳng cấp!`,
      );
    }
  }

  onOffside(params: { playerId: number; playerName: string }): void {
    this.audio.playOneShot('whistle_foul');
    if (!this.canSpeakPriority2()) return;
    this.markPriority2();
    this.audio.enqueueCommentary(
      [this.resolvePlayerKey(params.playerId, 'calm')],
      2,
      0,
      'BLV1',
      `Việt vị! ${params.playerName} đã di chuyển sớm.`,
    );
  }

  onCard(params: { playerId: number; playerName: string; card: 'yellow' | 'red' }): void {
    this.audio.playOneShot('whistle_foul');
    if (params.card === 'red') {
      // Cấp 3: thẻ đỏ ngắt lời ngay
      this.audio.enqueueCommentary(
        [this.resolvePlayerKey(params.playerId, 'scream')],
        3,
        0,
        'BLV1',
        `THẺ ĐỎ TRỰC TIẾP cho ${params.playerName}!`,
      );
    }
  }

  onNearMiss(params: { playerId: number; playerName: string; minute: number; homeTrailing: boolean }): void {
    const nameKey = this.resolvePlayerKey(params.playerId, 'excited');
    const missClip = this.pickRandomNoRepeat('miss');
    this.audio.triggerNearMissSequence(nameKey, params.playerName, params.minute, params.homeTrailing, missClip);
  }

  onGoal(params: {
    scorerId: number;
    scorerName: string;
    team: 0 | 1;
    score: [number, number];
    minute: number;
    homeChantKey?: string;
  }): void {
    const prevHome = this.context.homeScore;
    const prevAway = this.context.awayScore;
    const [newHome, newAway] = params.score;

    this.context.matchMinute = params.minute;
    this.context.homeScore = newHome;
    this.context.awayScore = newAway;

    const goals = (this.context.playerGoals[params.scorerId] ?? 0) + 1;
    this.context.playerGoals[params.scorerId] = goals;

    const isHome = params.team === 0;
    const tookLead = isHome ? newHome > newAway && prevHome <= prevAway : newAway > newHome && prevAway <= prevHome;
    const isEqualizer = newHome === newAway;

    let goalClip: string;
    if (goals >= 3 && this.audio.hasBuffer('blv1_hattrick')) {
      goalClip = 'blv1_hattrick';
    } else if (goals === 2 && this.audio.hasBuffer('blv1_brace')) {
      goalClip = 'blv1_brace';
    } else if (params.minute >= 85 && tookLead && this.audio.hasBuffer('blv1_late_winner')) {
      goalClip = 'blv1_late_winner';
    } else if (isEqualizer && this.audio.hasBuffer('blv1_equalizer')) {
      goalClip = 'blv1_equalizer';
    } else {
      goalClip = this.pickRandomNoRepeat('goal');
    }

    const subtitleTag = GOAL_SUBTITLES[goalClip] ?? 'VÀOOOOOO!';
    const transcriptSub = this.audio.getTranscript(goalClip);
    const nameScreamKey = this.resolvePlayerKey(params.scorerId, 'scream');
    const blv2Clip = this.pickRandomNoRepeat('after_goal');

    this.audio.triggerGoalSequence(
      nameScreamKey,
      isHome,
      params.homeChantKey,
      params.scorerName,
      goalClip,
      blv2Clip,
      transcriptSub ?? `${subtitleTag} ${params.scorerName} lập công!`,
    );
  }

  onRestartPhase(minute: number, homeScore: number, awayScore: number): void {
    this.syncMatchClock(minute, homeScore, awayScore);
    if (minute > 80 && homeScore < awayScore && Math.random() < 0.55 && this.audio.hasBuffer('blv2_late_trailing')) {
      this.enqueuePriority1('blv2_late_trailing', '[BLV 2] Thời gian không còn nhiều, họ buộc phải dâng cao...');
    } else if (Math.random() < 0.5) {
      const clip = this.pickRandomNoRepeat('midfield');
      this.enqueuePriority1(clip, this.audio.getTranscript(clip) ?? '[BLV 2] Nhịp độ trận đấu đang được đẩy lên rất cao!');
    }
  }

  private enqueuePriority1(clip: string, subtitle: string): void {
    const p: AudioPriority = 1;
    this.audio.enqueueCommentary([clip], p, 300, 'BLV2', subtitle);
  }
}
