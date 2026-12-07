import * as THREE from 'three';
import { Match } from '../engine/sim/match';
import { PITCHES, SIM_DT } from '../engine/sim/config';
import { TeamIdentity } from '../engine/sim/teams';
import { InputFrame, consumeEdges, emptyInput } from '../engine/sim/human';
import { Frame } from '../engine/game/frames';
import { Renderer, QUALITY } from '../engine/render/renderer';
import { MatchView } from '../engine/render/matchView';
import { CameraRig } from '../engine/render/camera';
import { CharacterAssets, loadCharacterAssets } from '../engine/render/characters/assets';
import { SurfaceTextures, loadSurfaceTextures } from '../engine/render/environment';
import { PlayerController } from './PlayerController';
import { CommentaryLine, StadiumAudioManager } from '../audio/StadiumAudioManager';
import { CommentaryDirector } from '../audio/CommentaryDirector';
import { api } from '../api/client';

export interface MatchPlayerSpec {
  id: number;
  name: string;
  slot: string;
  ovr: number;
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  audio_url: string | null;
  glb_url: string;
}

export interface MatchTeamConfig {
  id: number;
  name: string;
  code: string;
  primaryColor: string;
  secondaryColor: string;
  chantUrl: string | null;
  players: MatchPlayerSpec[]; // 11 players
}

export interface HudSnapshot {
  homeName: string;
  homeCode: string;
  homeColor: string;
  awayName: string;
  awayCode: string;
  awayColor: string;
  homeScore: number;
  awayScore: number;
  matchMinute: number;
  shotPower: number; // 0..1
  isChargingShot: boolean;
  isFinesse: boolean;
  stamina: number; // 0..100
  activePlayerName: string;
  activePlayerOvr: number;
  radarPlayers: Array<{ x: number; z: number; team: 0 | 1; isHuman: boolean }>;
  radarBall: { x: number; z: number };
  goalBanner: string | null;
  goalEvent: {
    scorerName: string;
    teamCode: string;
    teamColor: string;
    minute: number;
    speedKmh: number;
  } | null;
  subtitle: CommentaryLine | null;
}

const SLOTS = ['GK', 'LB', 'CB1', 'CB2', 'RB', 'CDM', 'CM1', 'CM2', 'LW', 'ST', 'RW'];
const SKIN = ['#8d5524', '#f1c27d', '#c68642', '#ffdbac', '#e0ac69', '#5c3a1e'];

function padRosterTo11(list: MatchPlayerSpec[], prefix: string): MatchPlayerSpec[] {
  const out = [...list];
  for (let i = out.length; i < 11; i++) {
    out.push({
      id: 9000 + i,
      name: `${prefix} ${SLOTS[i]}`,
      slot: SLOTS[i],
      ovr: 81,
      pac: 80,
      sho: 78,
      pas: 80,
      dri: 80,
      def: 76,
      audio_url: null,
      glb_url: '/assets/player.glb',
    });
  }
  return out.slice(0, 11);
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length < 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 155;
}

function toTeamIdentity(cfg: MatchTeamConfig): TeamIdentity {
  const light = isLightHex(cfg.primaryColor);
  return {
    id: `team-${cfg.id}`,
    name: cfg.name,
    short: cfg.code,
    primary: cfg.primaryColor,
    secondary: cfg.secondaryColor,
    shorts: cfg.secondaryColor,
    socks: cfg.primaryColor,
    keeper: light ? '#facc15' : '#22c55e',
    skinTones: SKIN,
    pattern: 'sleeves',
    trim: cfg.secondaryColor,
    boots: '#111111',
    away: {
      primary: light ? '#0f172a' : '#f8fafc',
      secondary: cfg.primaryColor,
      shorts: light ? '#0f172a' : '#f8fafc',
      socks: light ? '#0f172a' : '#f8fafc',
      pattern: 'sash',
      trim: cfg.primaryColor,
    },
  };
}

/**
 * Full 11v11 3D Stadium Scene powered directly by Open Clutch XI's 3D Three.js engine
 * (GLB skeletal footballers, GLSL jersey kit shaders, floodlit stadium, animated crowd & grass)
 * driven by FC Online PC controls (PlayerController) and StadiumAudioManager.
 */
export class StadiumScene {
  private renderer: Renderer;
  private cam: CameraRig;
  private match: Match;
  private view: MatchView | null = null;
  private characters: CharacterAssets | null = null;
  private surface: SurfaceTextures | null = null;

  private prevFrame: Frame;
  private curFrame: Frame;
  private simAccum = 0;
  private simTime = 0;

  private controller = new PlayerController();
  private inputFrame: InputFrame = emptyInput();
  private audio: StadiumAudioManager;
  private director: CommentaryDirector;

  private homeRoster: MatchPlayerSpec[];
  private awayRoster: MatchPlayerSpec[];
  private all22: MatchPlayerSpec[];
  private homeTeam: MatchTeamConfig;
  private awayTeam: MatchTeamConfig;

  private goalBanner: string | null = null;
  private goalBannerTimer = 0;
  private goalEvent: HudSnapshot['goalEvent'] = null;
  private ledTexture: THREE.CanvasTexture | null = null;
  private lastSubtitle: CommentaryLine | null = null;
  private subtitleTimer = 0;
  private finessePending = false;
  private readyForKickoff = false;
  private finished = false;
  private disposed = false;

  private rafId = 0;
  private lastNowMs = 0;
  private hudThrottle = 0;
  private excitement = 0;
  private wave = 0;
  private resizeObserver: ResizeObserver;

  private onHudUpdate: (snap: HudSnapshot) => void;
  private onMatchEnd: (res: { homeScore: number; awayScore: number }) => void;

  constructor(opts: {
    container: HTMLElement;
    homeTeam: MatchTeamConfig;
    awayTeam: MatchTeamConfig;
    onHudUpdate: (snap: HudSnapshot) => void;
    onMatchEnd: (res: { homeScore: number; awayScore: number }) => void;
  }) {
    this.homeTeam = opts.homeTeam;
    this.awayTeam = opts.awayTeam;
    this.onHudUpdate = opts.onHudUpdate;
    this.onMatchEnd = opts.onMatchEnd;

    this.homeRoster = padRosterTo11(opts.homeTeam.players, opts.homeTeam.code);
    this.awayRoster = padRosterTo11(opts.awayTeam.players, opts.awayTeam.code);
    this.all22 = [...this.homeRoster, ...this.awayRoster];

    this.audio = new StadiumAudioManager({
      onSubtitle: (line) => {
        this.lastSubtitle = line;
        this.subtitleTimer = 3.2;
      },
    });
    this.director = new CommentaryDirector(this.audio);

    // 1. Real Open Clutch XI WebGL2 Renderer + Bloom/Grade Pipeline
    this.renderer = new Renderer(opts.container);
    const w = opts.container.clientWidth || 1280;
    const h = opts.container.clientHeight || 720;
    this.cam = new CameraRig(PITCHES['11v11'], Math.max(1, w) / Math.max(1, h));
    this.cam.mode = 'broadcast';
    this.renderer.applyQuality('high', this.cam.camera);

    // 2. Real Open Clutch XI 11v11 Match Simulation (2.5 real minutes = 90' match)
    this.match = new Match({
      mode: 'match',
      format: '11v11',
      difficulty: 'medium',
      duration: 150,
      replays: 'off',
      autoSwitch: true,
      seed: (Date.now() & 0xfffffff) || 42,
      teamNames: [opts.homeTeam.name, opts.awayTeam.name],
    });

    // Apply user's 22 D1 player names to the 11v11 simulation players
    const homePlayers = this.match.world.players.filter((p) => p.team === 0);
    const awayPlayers = this.match.world.players.filter((p) => p.team === 1);
    homePlayers.forEach((p, idx) => {
      if (this.homeRoster[idx]) p.name = this.homeRoster[idx].name;
    });
    awayPlayers.forEach((p, idx) => {
      if (this.awayRoster[idx]) p.name = this.awayRoster[idx].name;
    });

    this.prevFrame = new Frame(this.match.world.players.length);
    this.curFrame = new Frame(this.match.world.players.length);
    this.curFrame.capture(this.match);
    this.prevFrame.copyFrom(this.curFrame);

    // Input defaults: S instant crisp pass, D hold-to-charge power bar shot
    this.inputFrame.passOnPress = true;
    this.inputFrame.shotOnPress = false;
    this.inputFrame.defendScheme = 'keys';

    this.wireMatchEvents();

    // Build initial view synchronously, then upgrade immediately once GLB characters & grass textures finish loading
    void this.bootAssetsAndAudio();

    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed) return;
      const cw = opts.container.clientWidth || window.innerWidth;
      const ch = opts.container.clientHeight || window.innerHeight;
      this.renderer.resize();
      this.cam.setAspect(Math.max(1, cw) / Math.max(1, ch));
    });
    this.resizeObserver.observe(opts.container);

    this.lastNowMs = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
  }

  private async bootAssetsAndAudio(): Promise<void> {
    const manifestPromise = api
      .audioManifest({
        playerIds: this.all22.map((p) => p.id),
        homeTeamId: this.homeTeam.id,
        awayTeamId: this.awayTeam.id,
      })
      .then((res) => res.fileMap)
      .catch(() => ({
        crowd_ambient: '/assets/audio/crowd_ambient.mp3',
        crowd_buildup: '/assets/audio/crowd_buildup.mp3',
        crowd_goal: '/assets/audio/crowd_goal.mp3',
        crowd_miss: '/assets/audio/crowd_miss.mp3',
        crowd_boo: '/assets/audio/crowd_boo.mp3',
        crowd_roar_short: '/assets/audio/crowd_roar_short.mp3',
        whistle_start: '/assets/audio/whistle_start.mp3',
        whistle_foul: '/assets/audio/whistle_foul.mp3',
        whistle_end: '/assets/audio/whistle_end.mp3',
      }));

    const [charsRes, surfRes, fileMap] = await Promise.all([
      loadCharacterAssets().catch(() => null),
      loadSurfaceTextures().catch(() => null),
      manifestPromise,
    ]);

    if (this.disposed) return;

    this.characters = charsRes;
    this.surface = surfRes;

    const identities: [TeamIdentity, TeamIdentity] = [toTeamIdentity(this.homeTeam), toTeamIdentity(this.awayTeam)];
    this.view = new MatchView(
      this.match,
      identities,
      QUALITY.high,
      'night',
      this.characters,
      { renderer: this.renderer.renderer, surface: this.surface },
      'men',
    );
    this.renderer.scene.add(this.view.root);
    this.addBroadcastLedBoards();
    this.renderer.setGrade('night');
    this.cam.setPitch(this.match.pitch);
    this.cam.cinematic = null;
    this.cam.cut();

    await this.audio.unlock();
    await this.audio.preloadFromManifest({
      players: this.all22,
      extraFileMap: fileMap,
    });
    if (this.disposed) return;

    this.readyForKickoff = true;
    this.audio.startAmbient();
    this.audio.playOneShot('whistle_start');
    this.director.onMatchIntro(this.homeTeam.name, this.awayTeam.name);
  }

  private specForSimPlayer(simId: number | null): MatchPlayerSpec {
    if (simId === null) return this.homeRoster[9];
    const p = this.match.world.players[simId];
    if (!p) return this.homeRoster[9];
    return (p.team === 0 ? this.homeRoster[p.index] : this.awayRoster[p.index]) ?? this.homeRoster[9];
  }

  private wireMatchEvents(): void {
    const ev = this.match.events;

    ev.on('kick', (e) => {
      const spec = this.specForSimPlayer(e.playerId);
      const simP = this.match.world.players[e.playerId];
      const attackDir = simP ? this.match.world.attackDir(simP.team) : 1;
      const halfLen = this.match.pitch.length / 2;
      const ballX = this.match.world.ball.pos.x;

      if (e.kind === 'shot') {
        if (this.finessePending && simP?.team === 0) {
          const curlSign = simP.pos.z >= 0 ? -1 : 1;
          this.match.world.ball.spin.y += curlSign * 26;
        }
        const wasFinesse = this.finessePending;
        this.finessePending = false;
        this.director.onShot({ playerId: spec.id, playerName: spec.name, finesse: wasFinesse });
        this.cam.kick(0.32);
      } else {
        const intensity = this.director.intensityForBallPosition(ballX, attackDir, halfLen);
        const inFinalThird = (ballX * attackDir) / Math.max(1, halfLen) >= 0.33;
        const isLongOrForward = e.speed >= 16;
        this.director.onPass({
          playerId: spec.id,
          playerName: spec.name,
          intensity,
          isSignificant: inFinalThird || isLongOrForward,
        });
      }
    });

    ev.on('tackle', (e) => {
      if (!e.won) return;
      const spec = this.specForSimPlayer(e.tacklerId);
      const simP = this.match.world.players[e.tacklerId];
      const attackDir = simP ? this.match.world.attackDir(simP.team) : 1;
      const intensity = this.director.intensityForBallPosition(
        this.match.world.ball.pos.x,
        attackDir,
        this.match.pitch.length / 2,
      );
      this.director.onSteal({ playerId: spec.id, playerName: spec.name, intensity });
    });

    ev.on('save', (e) => {
      const spec = this.specForSimPlayer(e.keeperId);
      const simP = this.match.world.players[e.keeperId];
      this.director.onSave({
        keeperId: spec.id,
        keeperName: spec.name,
        keeperTeam: (simP?.team ?? 0) as 0 | 1,
      });
    });

    ev.on('offside', (e) => {
      const spec = this.specForSimPlayer(e.playerId);
      this.director.onOffside({ playerId: spec.id, playerName: spec.name });
    });

    ev.on('card', (e) => {
      const spec = this.specForSimPlayer(e.playerId);
      this.director.onCard({ playerId: spec.id, playerName: spec.name, card: e.card });
    });

    ev.on('whistle', (e) => {
      const key = e.kind === 'final' ? 'whistle_end' : e.kind === 'long' ? 'whistle_foul' : 'whistle_start';
      this.audio.playOneShot(key);
    });

    ev.on('nearMiss', () => {
      const lk = this.match.world.lastKick;
      const spec = this.specForSimPlayer(lk?.playerId ?? null);
      this.director.onNearMiss({
        playerId: spec.id,
        playerName: spec.name,
        minute: this.match.minute,
        homeTrailing: this.match.score[0] < this.match.score[1],
      });
    });

    ev.on('goal', (e) => {
      const scorer = this.specForSimPlayer(e.scorerId);
      const isHome = e.team === 0;
      const code = isHome ? this.homeTeam.code : this.awayTeam.code;
      this.goalBanner = `VÀOOOO! ${scorer.name} (${code})`;
      this.goalBannerTimer = 4.0;
      const bv = this.match.world.ball.vel;
      const rawKmh = Math.round(Math.hypot(bv.x, bv.y, bv.z) * 3.6);
      const speedKmh = Math.max(72, Math.min(134, rawKmh > 25 ? rawKmh : 96 + (scorer.sho % 24)));
      this.goalEvent = {
        scorerName: scorer.name,
        teamCode: code,
        teamColor: isHome ? this.homeTeam.primaryColor : this.awayTeam.primaryColor,
        minute: Math.min(90, Math.floor(this.match.minute)),
        speedKmh,
      };
      this.excitement = 1;
      this.wave = 1;

      const goalX = (this.match.world.attackDir(e.team) * this.match.pitch.length) / 2;
      const cols = isHome ? [this.homeTeam.primaryColor, this.homeTeam.secondaryColor] : [this.awayTeam.primaryColor, this.awayTeam.secondaryColor];
      this.view?.celebration.burst(goalX, cols);

      this.director.onGoal({
        scorerId: scorer.id,
        scorerName: scorer.name,
        team: e.team as 0 | 1,
        score: e.score,
        minute: this.match.minute,
        homeChantKey: this.homeTeam.chantUrl ? 'chant_home' : undefined,
      });
    });

    ev.on('phase', (e) => {
      if (e.phase === 'restart') {
        this.director.onRestartPhase(this.match.minute, this.match.score[0], this.match.score[1]);
      }
    });

    ev.on('fullTime', (e) => {
      if (this.finished) return;
      this.finished = true;
      this.audio.playOneShot('whistle_end');
      this.emitHud();
      this.onMatchEnd({ homeScore: e.score[0], awayScore: e.score[1] });
    });
  }

  private loop = (nowMs: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const dt = Math.min(0.05, Math.max(0.001, (nowMs - this.lastNowMs) / 1000));
    this.lastNowMs = nowMs;
    this.simTime += dt;

    if (this.subtitleTimer > 0) {
      this.subtitleTimer -= dt;
      if (this.subtitleTimer <= 0) this.lastSubtitle = null;
    }
    if (this.goalBannerTimer > 0) {
      this.goalBannerTimer -= dt;
      if (this.goalBannerTimer <= 0) {
        this.goalBanner = null;
        this.goalEvent = null;
      }
    }
    if (this.ledTexture) {
      this.ledTexture.offset.x = (this.ledTexture.offset.x + dt * 0.08) % 1;
    }

    if (!this.finished && this.readyForKickoff) {
      const ctrl = this.match.world.controller;
      const humanId = this.match.human?.id ?? -1;
      const activeHasBall = ctrl !== null && ctrl.id === humanId;

      const inp = this.controller.sample(dt, activeHasBall);
      const ax = this.cam.groundAxes();

      // Map screen-oriented Arrows/WASD into world XZ along CameraRig axes
      // In broadcast view: up arrow (moveZ = -1) means camera.fwd (+fwd)
      const screenForward = -inp.moveZ;
      const screenRight = inp.moveX;
      this.inputFrame.move.x = ax.fwd.x * screenForward + ax.right.x * screenRight;
      this.inputFrame.move.z = ax.fwd.z * screenForward + ax.right.z * screenRight;
      this.inputFrame.sprint = inp.sprint;

      // S -> Pass
      this.inputFrame.buttons.pass.down = false;
      this.inputFrame.buttons.pass.pressed = inp.passPressed;
      this.inputFrame.buttons.pass.released = inp.passPressed;
      this.inputFrame.buttons.pass.held = inp.passPressed ? 0.12 : 0;

      // D -> Shoot (hold to charge) / Tackle off-ball
      if (inp.shootReleased) this.finessePending = inp.finesseHeld;
      this.inputFrame.buttons.shoot.down = inp.shootDown;
      this.inputFrame.buttons.shoot.pressed = inp.tacklePressed;
      this.inputFrame.buttons.shoot.released = inp.shootReleased;
      this.inputFrame.buttons.shoot.held = inp.shootReleased ? inp.shootPower * 0.9 : inp.shootHeldTime;

      // Tackle fallback button when defending
      this.inputFrame.buttons.tackle.pressed = inp.tacklePressed;
      this.inputFrame.buttons.tackle.down = inp.tacklePressed;

      // Tab / Q -> Switch Player
      this.inputFrame.buttons.switch.pressed = inp.switchPressed;

      this.simAccum += dt;
      while (this.simAccum >= SIM_DT) {
        this.prevFrame.copyFrom(this.curFrame);
        this.match.step(SIM_DT, this.inputFrame);
        consumeEdges(this.inputFrame);
        this.curFrame.capture(this.match);
        this.simAccum -= SIM_DT;
      }

      // Distance from ball to opponent penalty box (< 25m) ramps stadium crowd audio
      const goalX = this.match.pitch.length / 2;
      const distGoal = Math.min(
        Math.hypot(this.match.world.ball.pos.x - goalX, this.match.world.ball.pos.z),
        Math.hypot(this.match.world.ball.pos.x + goalX, this.match.world.ball.pos.z),
      );
      this.audio.updateCrowdTension(distGoal);
    }

    if (this.view) {
      const alpha = Math.max(0, Math.min(1, this.simAccum / SIM_DT));
      this.view.interpolate(this.prevFrame, this.curFrame, alpha);
      const focusIdx = this.match.human?.id ?? -1;
      const focusVec = focusIdx >= 0 ? this.view.playerPos[focusIdx] : null;

      this.cam.update(dt, {
        ball: this.view.ballPos,
        ballVel: this.view.ballVel,
        focus: focusVec,
        attackDir: 1,
        players: this.view.playerPos,
      });

      this.excitement = Math.max(0, this.excitement - dt * 0.25);
      this.wave = Math.max(0, this.wave - dt * 0.3);

      this.view.render(
        this.prevFrame,
        this.curFrame,
        alpha,
        dt,
        {
          humanId: this.match.human?.id ?? null,
          passTarget: null,
          penAim: null,
          time: this.simTime,
          showIndicator: true,
        },
        this.cam.camera,
        this.excitement,
        this.wave,
      );
      this.renderer.render(this.cam.camera);
    } else {
      this.renderer.render(this.cam.camera);
    }

    this.hudThrottle += dt;
    if (this.hudThrottle >= 0.033) {
      this.hudThrottle = 0;
      this.emitHud();
    }
  };

  private emitHud(): void {
    const activeSim = this.match.human;
    const activeSpec = this.specForSimPlayer(activeSim?.id ?? null);
    const peek = this.controller.peekHud();
    const len = this.match.pitch.length;
    const wid = this.match.pitch.width;

    this.onHudUpdate({
      homeName: this.homeTeam.name,
      homeCode: this.homeTeam.code,
      homeColor: this.homeTeam.primaryColor,
      awayName: this.awayTeam.name,
      awayCode: this.awayTeam.code,
      awayColor: this.awayTeam.primaryColor,
      homeScore: this.match.score[0],
      awayScore: this.match.score[1],
      matchMinute: Math.min(90, Math.floor(this.match.minute)),
      shotPower: peek.shootPower,
      isChargingShot: peek.shootDown,
      isFinesse: peek.finesseHeld,
      stamina: peek.stamina,
      activePlayerName: activeSpec.name,
      activePlayerOvr: activeSpec.ovr,
      radarPlayers: this.match.world.players.map((p) => ({
        x: (p.pos.x / len + 0.5) * 100,
        z: (p.pos.z / wid + 0.5) * 100,
        team: p.team,
        isHuman: p.id === activeSim?.id,
      })),
      radarBall: {
        x: (this.match.world.ball.pos.x / len + 0.5) * 100,
        z: (this.match.world.ball.pos.z / wid + 0.5) * 100,
      },
      goalBanner: this.goalBanner,
      goalEvent: this.goalEvent,
      subtitle: this.lastSubtitle,
    });
  }

  /** Thêm bảng LED quảng cáo chạy chữ quanh đường biên dọc & ánh đèn pha sân đêm 60fps. */
  private addBroadcastLedBoards(): void {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 96;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#070B14';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#00E5FF';
      ctx.fillRect(0, 0, canvas.width, 6);
      ctx.fillStyle = '#C8FF00';
      ctx.fillRect(0, canvas.height - 6, canvas.width, 6);
      ctx.font = '900 44px "Barlow Condensed", sans-serif';
      ctx.fillStyle = '#FFFFFF';
      ctx.textBaseline = 'middle';
      const bannerText = `FC RON ONLINE   ★   ${this.homeTeam.name.toUpperCase()}  VS  ${this.awayTeam.name.toUpperCase()}   ★   DARK STADIUM BROADCAST   ★   `;
      ctx.fillText(bannerText, 16, canvas.height / 2 + 2);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.repeat.set(4, 1);
    this.ledTexture = tex;

    const mat = new THREE.MeshBasicMaterial({ map: tex });
    const pitchLen = this.match.pitch.length;
    const halfW = this.match.pitch.width / 2;
    const boardGeo = new THREE.PlaneGeometry(pitchLen + 4, 1.15);

    const northBoard = new THREE.Mesh(boardGeo, mat);
    northBoard.position.set(0, 0.58, -(halfW + 2.4));
    this.renderer.scene.add(northBoard);

    const southBoard = new THREE.Mesh(boardGeo, mat);
    southBoard.position.set(0, 0.58, halfW + 2.4);
    southBoard.rotation.y = Math.PI;
    this.renderer.scene.add(southBoard);

    // Đèn pha sân đêm tạo chiều sâu ánh sáng dịu mắt (tối ưu 60fps)
    const rimLight = new THREE.DirectionalLight('#7dd3fc', 0.45);
    rimLight.position.set(-32, 42, -28);
    this.renderer.scene.add(rimLight);
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controller.dispose();
    this.audio.dispose();
    this.view?.dispose();
    this.renderer.dispose();
  }
}
