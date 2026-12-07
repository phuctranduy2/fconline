import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BlendFunction,
  EffectComposer,
  EffectPass,
  RenderPass,
  SelectiveBloomEffect,
  VignetteEffect,
} from 'postprocessing';
import {
  ApplyForce,
  BatchedRenderer,
  Bezier,
  ColorOverLife,
  ColorRange,
  ConeEmitter,
  ConstantColor,
  ConstantValue,
  Gradient,
  IntervalValue,
  ParticleSystem,
  PiecewiseBezier,
  RenderMode,
  SizeOverLife,
  SphereEmitter,
  Vector3 as QuarksVector3,
  Vector4,
} from 'three.quarks';
import gsap from 'gsap';
import { getSharedCharacterAssets } from '../engine/render/characters/assets';
import { Footballer, OG } from '../engine/render/characters/footballer';
import { createKitAtlas } from '../engine/render/characters/kitMaterial';
import type { PoseInput } from '../engine/render/playerModel';
import { Anim } from '../engine/sim/player';
import { formatUsd, type UserCard } from '../api/client';
import { lobbyAudio } from '../audio/LobbyAudio';
import { getCardFrame, PremiumPlayerCard } from './PremiumPlayerCard';

interface Walkout3DSceneProps {
  card: UserCard;
  onFinish: () => void;
}

type StagePhase =
  | 'pack'
  | 'pack_charge'
  | 'burst_flash'
  | 'tunnel_fire'
  | 'flag'
  | 'position'
  | 'season'
  | 'exit_flash'
  | 'walkout'
  | 'reveal';

const NATION_FLAG_MAP: Record<string, string> = {
  france: 'fr',
  brazil: 'br',
  england: 'gb-eng',
  spain: 'es',
  norway: 'no',
  egypt: 'eg',
  netherlands: 'nl',
  germany: 'de',
  argentina: 'ar',
  uruguay: 'uy',
  portugal: 'pt',
  belgium: 'be',
  cameroon: 'cm',
  morocco: 'ma',
  croatia: 'hr',
  italy: 'it',
  vietnam: 'vn',
};

interface SeasonTheme {
  ribColor: string;
  beamColor: string;
  backdropTop: string;
  backdropBot: string;
  pedestalTop: string;
  pedestalBot: string;
  accentHex: string;
  kitPrimary: string;
  kitSecondary: string;
}

function getSeasonTheme(ovr: number): SeasonTheme {
  if (ovr >= 89) {
    return {
      ribColor: '#fde047',
      beamColor: '#fbbf24',
      backdropTop: '#1e3a8a',
      backdropBot: '#061133',
      pedestalTop: '#fef08a',
      pedestalBot: '#a16207',
      accentHex: '#fde047',
      kitPrimary: '#1d4ed8',
      kitSecondary: '#facc15',
    };
  }
  if (ovr >= 87) {
    return {
      ribColor: '#38bdf8',
      beamColor: '#00e5ff',
      backdropTop: '#0e7490',
      backdropBot: '#041428',
      pedestalTop: '#7dd3fc',
      pedestalBot: '#0369a1',
      accentHex: '#38bdf8',
      kitPrimary: '#0284c7',
      kitSecondary: '#e0f2fe',
    };
  }
  return {
    ribColor: '#a3e635',
    beamColor: '#34d399',
    backdropTop: '#065f46',
    backdropBot: '#031510',
    pedestalTop: '#bef264',
    pedestalBot: '#15803d',
    accentHex: '#c8ff00',
    kitPrimary: '#047857',
    kitSecondary: '#c8ff00',
  };
}

function makeEntranceWallTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 2048, 512);
  grad.addColorStop(0, '#eef2f6');
  grad.addColorStop(0.5, '#f8fafc');
  grad.addColorStop(1, '#dce5ef');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 2048, 512);

  const topShade = ctx.createLinearGradient(0, 0, 0, 90);
  topShade.addColorStop(0, 'rgba(15, 23, 42, 0.18)');
  topShade.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = topShade;
  ctx.fillRect(0, 0, 2048, 90);

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 480, 2048, 32);

  ctx.strokeStyle = 'rgba(16, 185, 129, 0.45)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(420, 0);
  ctx.lineTo(540, 256);
  ctx.lineTo(420, 480);
  ctx.moveTo(1540, 0);
  ctx.lineTo(1420, 256);
  ctx.lineTo(1540, 480);
  ctx.stroke();

  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.arc(820, 256, 36, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 26px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('FC', 820, 258);

  ctx.fillStyle = '#090d16';
  ctx.font = 'italic 900 84px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('FC RON ONLINE', 874, 258);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeEntranceCeilingTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 1024;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 1024);
  grad.addColorStop(0, '#eef3f8');
  grad.addColorStop(1, '#cfd9e6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 1024);

  ctx.strokeStyle = 'rgba(16, 185, 129, 0.18)';
  ctx.lineWidth = 3;
  for (let y = 128; y < 1024; y += 180) {
    ctx.beginPath();
    ctx.moveTo(40, y);
    ctx.lineTo(472, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePackEnvelopeTexture(cardArtUrl: string, tag: string, theme: SeasonTheme): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 720;
  const ctx = c.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 0, 720);
  grad.addColorStop(0, theme.backdropTop);
  grad.addColorStop(0.65, '#0b183d');
  grad.addColorStop(1, theme.backdropBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 720);

  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.beginPath();
  ctx.moveTo(0, 120);
  ctx.lineTo(512, 340);
  ctx.lineTo(512, 480);
  ctx.lineTo(0, 260);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = theme.accentHex;
  ctx.lineWidth = 14;
  ctx.strokeRect(18, 18, 476, 684);

  ctx.fillStyle = '#070b14';
  ctx.fillRect(36, 46, 440, 72);
  ctx.fillStyle = theme.accentHex;
  ctx.font = 'italic 900 44px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`25 ${tag} PACK`, 256, 84);

  ctx.fillStyle = theme.kitPrimary;
  ctx.strokeStyle = theme.accentHex;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.moveTo(192, 230);
  ctx.lineTo(132, 262);
  ctx.lineTo(156, 355);
  ctx.lineTo(188, 342);
  ctx.lineTo(188, 485);
  ctx.lineTo(324, 485);
  ctx.lineTo(324, 342);
  ctx.lineTo(356, 355);
  ctx.lineTo(380, 262);
  ctx.lineTo(320, 230);
  ctx.quadraticCurveTo(256, 260, 192, 230);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 56px "Barlow Condensed", sans-serif';
  ctx.fillText(tag, 256, 368);

  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(110, 560, 292, 54);
  ctx.fillStyle = '#070b14';
  ctx.font = '900 28px "Barlow Condensed", sans-serif';
  ctx.fillText('WALKOUT GUARANTEE', 256, 589);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;

  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    ctx.globalAlpha = 0.25;
    ctx.drawImage(img, 36, 130, 440, 460);
    ctx.globalAlpha = 1;
    tex.needsUpdate = true;
  };
  img.src = cardArtUrl;

  return tex;
}

function makeSideBannerTexture(tag: string, theme: SeasonTheme): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, theme.backdropTop);
  grad.addColorStop(1, theme.backdropBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  for (let i = -2; i < 8; i++) {
    ctx.beginPath();
    ctx.moveTo(i * 90, 0);
    ctx.lineTo(i * 90 + 180, 512);
    ctx.stroke();
  }

  ctx.fillStyle = theme.accentHex;
  ctx.font = 'italic 900 108px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tag, 256, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePedestalRimTexture(tag: string, theme: SeasonTheme): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, theme.pedestalTop);
  grad.addColorStop(0.55, theme.accentHex);
  grad.addColorStop(1, theme.pedestalBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 128);

  ctx.fillStyle = '#090d16';
  ctx.font = '900 44px "Barlow Condensed", sans-serif';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 4; i++) {
    ctx.fillText(`25 ${tag}   ★`, i * 256 + 24, 66);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawWingScreenCanvas(
  ctx: CanvasRenderingContext2D,
  mode: 'logo' | 'stats' | 'price',
  card: UserCard,
  tag: string,
  theme: SeasonTheme,
): void {
  const W = 768;
  const H = 512;
  const grad = ctx.createRadialGradient(W / 2, H / 2, 30, W / 2, H / 2, 460);
  grad.addColorStop(0, theme.backdropTop);
  grad.addColorStop(1, theme.backdropBot);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(280, 0);
  ctx.lineTo(140, H);
  ctx.lineTo(0, H);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(W, 0);
  ctx.lineTo(W - 220, 0);
  ctx.lineTo(W - 80, H);
  ctx.lineTo(W, H);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = theme.accentHex;
  ctx.fillRect(0, 0, W, 10);
  ctx.fillRect(0, H - 10, W, 10);

  if (mode === 'logo') {
    ctx.strokeStyle = theme.accentHex;
    ctx.fillStyle = 'rgba(7, 11, 20, 0.72)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(W / 2, 90);
    ctx.lineTo(W / 2 + 115, 130);
    ctx.lineTo(W / 2 + 102, 310);
    ctx.lineTo(W / 2, 405);
    ctx.lineTo(W / 2 - 102, 310);
    ctx.lineTo(W / 2 - 115, 130);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = theme.accentHex;
    ctx.font = 'italic 900 84px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(tag, W / 2, 232);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = '700 28px "Barlow Condensed", sans-serif';
    ctx.fillText('25 SEASON WALKOUT', W / 2, 312);
    return;
  }

  if (mode === 'stats') {
    ctx.fillStyle = theme.accentHex;
    ctx.font = '900 32px "Barlow Condensed", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`OVR ${card.ovr}  ·  ${card.position}`, 48, 66);

    const rows: [string, number][] = [
      ['TỐC ĐỘ', card.pac],
      ['SÚT', card.sho],
      ['CHUYỀN', card.pas],
      ['RÊ BÓNG', card.dri],
      ['PHÒNG NGỰ', card.def],
      ['THỂ LỰC', card.phy],
    ];
    rows.forEach(([label, val], idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = 48 + col * 348;
      const y = 112 + row * 124;

      ctx.fillStyle = 'rgba(4, 10, 26, 0.65)';
      ctx.fillRect(x, y, 320, 102);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, 320, 102);

      ctx.fillStyle = '#94a3b8';
      ctx.font = '700 24px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(label, x + 22, y + 36);

      ctx.fillStyle = val >= 90 ? '#c8ff00' : val >= 85 ? '#fde047' : '#ffffff';
      ctx.font = '900 58px "Barlow Condensed", sans-serif';
      ctx.textAlign = 'right';
      ctx.fillText(String(val), x + 298, y + 72);
    });
    return;
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 30px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CHỈ SỐ TỔNG QUÁT', W / 2, 86);

  ctx.fillStyle = '#c8ff00';
  ctx.font = '900 132px "Barlow Condensed", sans-serif';
  ctx.fillText(String(card.ovr), W / 2, 198);

  ctx.strokeStyle = 'rgba(255,255,255,0.2)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(120, 268);
  ctx.lineTo(W - 120, 268);
  ctx.stroke();

  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 28px "Barlow Condensed", sans-serif';
  ctx.fillText('GIÁ TRỊ THỊ TRƯỜNG CHUYỂN NHƯỢNG', W / 2, 314);

  ctx.fillStyle = '#fde047';
  ctx.font = '900 72px "Barlow Condensed", sans-serif';
  ctx.fillText(formatUsd(card.price), W / 2, 392);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 28px "Barlow Condensed", sans-serif';
  ctx.fillText(`${card.club.toUpperCase()}  ·  ${card.nation.toUpperCase()}`, W / 2, 456);
}

function makeGlowParticleTexture(core: string, edge: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const grad = ctx.createRadialGradient(64, 64, 4, 64, 64, 60);
  grad.addColorStop(0, core);
  grad.addColorStop(0.4, edge);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

function playBassHit(freq: number, dur = 0.4): void {
  const AC =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  const ctx = new AC();
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(freq, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * 0.36), now + dur);
  gain.gain.setValueAtTime(0.28, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + dur + 0.05);
  window.setTimeout(() => void ctx.close().catch(() => {}), (dur + 0.2) * 1000);
}

export function Walkout3DScene({ card, onFinish }: Walkout3DSceneProps) {
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const [phase, setPhase] = useState<StagePhase>('pack');
  const phaseRef = useRef<StagePhase>('pack');
  phaseRef.current = phase;

  const frameInfo = getCardFrame(card);
  const theme = getSeasonTheme(card.ovr);
  const flagCode = NATION_FLAG_MAP[card.nation.trim().toLowerCase()];
  const flagUrl = flagCode ? `/assets/flags/${flagCode}.svg` : null;

  useEffect(() => {
    const timers: number[] = [];
    const at = (ms: number, next: StagePhase, freq?: number) => {
      timers.push(
        window.setTimeout(() => {
          setPhase(next);
          if (freq) playBassHit(freq);
        }, ms),
      );
    };

    playBassHit(85, 0.45);
    at(2400, 'pack_charge', 140);
    at(3400, 'burst_flash', 260);
    at(3720, 'tunnel_fire', 110);
    at(5600, 'flag', 150);
    at(7400, 'position', 195);
    at(9050, 'season', 245);
    at(10700, 'exit_flash', 340);
    at(11050, 'walkout', 180);
    at(14100, 'reveal', 520);

    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        e.preventDefault();
        timers.forEach((id) => window.clearTimeout(id));
        setPhase('reveal');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  useEffect(() => {
    const container = canvasHostRef.current;
    if (!container) return;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#040710');
    scene.fog = new THREE.FogExp2('#040710', 0.013);

    const camera = new THREE.PerspectiveCamera(44, w / Math.max(1, h), 0.1, 150);
    camera.position.set(0, 1.95, 25.6);

    const renderer = new THREE.WebGLRenderer({
      powerPreference: 'high-performance',
      antialias: false,
      stencil: false,
      depth: true,
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    renderer.setSize(w, h);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    container.appendChild(renderer.domElement);

    // HDR Environment Reflections (PMREM RoomEnvironment) for metallic gold/steel surfaces
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    pmrem.dispose();

    // pmndrs/postprocessing SelectiveBloom + Vignette (ONLY neon strips & VFX glow!)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));

    const bloomEffect = new SelectiveBloomEffect(scene, camera, {
      blendFunction: BlendFunction.ADD,
      mipmapBlur: true,
      luminanceThreshold: 0.35,
      luminanceSmoothing: 0.25,
      intensity: 1.45,
      radius: 0.52,
    });
    bloomEffect.ignoreBackground = true;

    const vignetteEffect = new VignetteEffect({
      eskil: false,
      offset: 0.2,
      darkness: 0.45,
    });

    const effectPass = new EffectPass(camera, bloomEffect, vignetteEffect);
    composer.addPass(effectPass);

    // Lighting
    scene.add(new THREE.AmbientLight('#d8e6ff', 0.85));

    const stageKey = new THREE.SpotLight('#fff8e6', 80, 50, Math.PI / 3, 0.45, 1.2);
    stageKey.position.set(0, 10.5, -13);
    stageKey.target.position.set(0, 1.2, -22);
    scene.add(stageKey);
    scene.add(stageKey.target);

    const playerKey = new THREE.SpotLight('#ffffff', 52, 24, Math.PI / 4, 0.45, 1.15);
    playerKey.position.set(-2.5, 6.2, -14.5);
    playerKey.target.position.set(-1.7, 1.1, -18.5);
    scene.add(playerKey);
    scene.add(playerKey.target);

    const leftRim = new THREE.PointLight('#38bdf8', 26, 20);
    leftRim.position.set(-5.8, 3.2, -18.5);
    scene.add(leftRim);

    const rightRim = new THREE.PointLight(theme.accentHex, 26, 20);
    rightRim.position.set(5.8, 3.2, -18.5);
    scene.add(rightRim);

    // =========================================================================
    // REAL-TIME MIRROR FLOOR REFLECTOR (Entrance + Tunnel: Z = 28 -> -11)
    // =========================================================================
    const mirrorFloor = new Reflector(new THREE.PlaneGeometry(8.6, 40), {
      clipBias: 0.003,
      textureWidth: Math.min(1024, Math.floor(w * 0.75)),
      textureHeight: Math.min(1024, Math.floor(h * 0.75)),
      color: 0x3b4559,
    });
    mirrorFloor.rotation.x = -Math.PI / 2;
    mirrorFloor.position.set(0, 0, 8.5);
    scene.add(mirrorFloor);

    // Subtle dark satin tint overlay over Reflector for sleek polished-concrete sheen
    const floorTint = new THREE.Mesh(
      new THREE.PlaneGeometry(8.6, 40),
      new THREE.MeshBasicMaterial({
        color: '#070b14',
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
      }),
    );
    floorTint.rotation.x = -Math.PI / 2;
    floorTint.position.set(0, 0.004, 8.5);
    scene.add(floorTint);

    // =========================================================================
    // ZONE 1: Bright Studio Entrance Hall + Architectural Portal (Z = 28 -> 13.8)
    // =========================================================================
    const wallTex = makeEntranceWallTexture();
    const whiteWallMat = new THREE.MeshBasicMaterial({ map: wallTex });
    const leftEntWall = new THREE.Mesh(new THREE.PlaneGeometry(16, 4.5), whiteWallMat);
    leftEntWall.position.set(-4.3, 2.25, 20);
    leftEntWall.rotation.y = Math.PI / 2 - 0.1;
    scene.add(leftEntWall);

    const rightEntWall = new THREE.Mesh(new THREE.PlaneGeometry(16, 4.5), whiteWallMat);
    rightEntWall.position.set(4.3, 2.25, 20);
    rightEntWall.rotation.y = -Math.PI / 2 + 0.1;
    scene.add(rightEntWall);

    const ceilTex = makeEntranceCeilingTexture();
    const entCeil = new THREE.Mesh(
      new THREE.PlaneGeometry(10.5, 16),
      new THREE.MeshBasicMaterial({ map: ceilTex }),
    );
    entCeil.rotation.x = Math.PI / 2;
    entCeil.position.set(0, 4.5, 20);
    scene.add(entCeil);

    const fasciaMat = new THREE.MeshStandardMaterial({ color: '#0b101b', roughness: 0.45, metalness: 0.5 });
    const archTop = new THREE.Mesh(new THREE.PlaneGeometry(10, 1.4), fasciaMat);
    archTop.position.set(0, 4.2, 13.8);
    scene.add(archTop);
    [-4.1, 4.1].forEach((x) => {
      const archSide = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 4.6), fasciaMat);
      archSide.position.set(x, 2.25, 13.8);
      scene.add(archSide);
    });

    // Selective-Bloomed Neon Materials!
    const neonGreenMat = new THREE.MeshBasicMaterial({ color: '#10b981' });
    const neonCyanMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    const ribNeonMat = new THREE.MeshBasicMaterial({ color: theme.ribColor });
    const whiteLaserMat = new THREE.MeshBasicMaterial({
      color: '#e0f2fe',
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const addBloomMesh = (mesh: THREE.Object3D) => {
      bloomEffect.selection.add(mesh);
      return mesh;
    };

    const portalZ = 13.78;
    const pTop = new THREE.Mesh(new THREE.BoxGeometry(5.52, 0.08, 0.08), neonGreenMat);
    pTop.position.set(0, 3.55, portalZ);
    scene.add(addBloomMesh(pTop));
    const pBot = new THREE.Mesh(new THREE.BoxGeometry(5.52, 0.05, 0.08), neonGreenMat);
    pBot.position.set(0, 0.03, portalZ);
    scene.add(addBloomMesh(pBot));
    [-2.74, 2.74].forEach((x) => {
      const pSide = new THREE.Mesh(new THREE.BoxGeometry(0.08, 3.56, 0.08), neonGreenMat);
      pSide.position.set(x, 1.79, portalZ);
      scene.add(addBloomMesh(pSide));
    });

    [-1.75, 1.75].forEach((x) => {
      const gTrack = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 15.5), neonGreenMat);
      gTrack.rotation.x = -Math.PI / 2;
      gTrack.position.set(x, 0.015, 21.5);
      scene.add(addBloomMesh(gTrack));

      const yTrack = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 25), ribNeonMat);
      yTrack.rotation.x = -Math.PI / 2;
      yTrack.position.set(x, 0.015, 0.5);
      scene.add(addBloomMesh(yTrack));
    });

    // 3D Metallic Beveled Pack Box
    const packTex = makePackEnvelopeTexture(frameInfo.src, frameInfo.tag, theme);
    const packEdgeMat = new THREE.MeshStandardMaterial({
      color: theme.accentHex,
      metalness: 0.9,
      roughness: 0.2,
    });
    const packMesh = new THREE.Mesh(new THREE.BoxGeometry(1.75, 2.45, 0.14), [
      packEdgeMat,
      packEdgeMat,
      packEdgeMat,
      packEdgeMat,
      new THREE.MeshBasicMaterial({ map: packTex }),
      packEdgeMat,
    ]);
    packMesh.position.set(0, 1.85, 16.0);
    scene.add(packMesh);

    // Pack Charge Halo (only visible during 'pack_charge')
    const packCoreMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.15, 2.9),
      new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    packCoreMesh.position.set(0, 1.85, 16.12);
    scene.add(addBloomMesh(packCoreMesh));

    // =========================================================================
    // ZONE 2: Dark Metallic Tunnel + V Chevrons + Ribbed Arches + Side Lasers
    // =========================================================================
    const darkTunnelMat = new THREE.MeshStandardMaterial({ color: '#070b14', roughness: 0.3, metalness: 0.85 });
    [-3.15, 3.15].forEach((x) => {
      const sideWall = new THREE.Mesh(new THREE.PlaneGeometry(25, 4.2), darkTunnelMat);
      sideWall.position.set(x, 2.1, 1);
      sideWall.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(sideWall);
    });
    const darkCeil = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 25), darkTunnelMat);
    darkCeil.rotation.x = Math.PI / 2;
    darkCeil.position.set(0, 4.1, 1);
    scene.add(darkCeil);

    const sideBannerTex = makeSideBannerTexture(frameInfo.tag, theme);
    const sideBannerMat = new THREE.MeshBasicMaterial({ map: sideBannerTex });
    [-3.1, 3.1].forEach((x) => {
      const banner = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 3.3), sideBannerMat);
      banner.position.set(x, 1.95, 7.6);
      banner.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      scene.add(banner);
    });

    for (let z = 10.5; z >= 4.5; z -= 1.4) {
      const leftChev = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 0.06), ribNeonMat);
      leftChev.position.set(-0.82, 4.02, z);
      leftChev.rotation.y = 0.34;
      scene.add(addBloomMesh(leftChev));

      const rightChev = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.04, 0.06), ribNeonMat);
      rightChev.position.set(0.82, 4.02, z);
      rightChev.rotation.y = -0.34;
      scene.add(addBloomMesh(rightChev));
    }

    const midTop = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.06, 0.06), ribNeonMat);
    midTop.position.set(0, 3.85, 3.5);
    scene.add(addBloomMesh(midTop));
    [-3.02, 3.02].forEach((x) => {
      const midSide = new THREE.Mesh(new THREE.BoxGeometry(0.06, 3.85, 0.06), ribNeonMat);
      midSide.position.set(x, 1.92, 3.5);
      scene.add(addBloomMesh(midSide));
    });

    const laserBeams: THREE.Mesh[] = [];
    for (let z = 2.4; z >= -10.2; z -= 1.55) {
      const ceilRib = new THREE.Mesh(new THREE.BoxGeometry(6.1, 0.035, 0.05), ribNeonMat);
      ceilRib.position.set(0, 4.02, z);
      scene.add(addBloomMesh(ceilRib));

      [-3.08, 3.08].forEach((x) => {
        const wallRib = new THREE.Mesh(new THREE.BoxGeometry(0.035, 4.0, 0.05), ribNeonMat);
        wallRib.position.set(x, 2.0, z);
        scene.add(addBloomMesh(wallRib));
      });

      [1.0, 2.0, 3.0].forEach((y) => {
        [-3.09, 3.09].forEach((x) => {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 1.45), ribNeonMat);
          rail.position.set(x, y, z);
          scene.add(addBloomMesh(rail));
        });
      });

      if (z <= 0 && z >= -8) {
        [-3.02, 3.02].forEach((x) => {
          for (const angle of [-0.14, 0, 0.14]) {
            const laser = new THREE.Mesh(new THREE.PlaneGeometry(2.85, 0.025), whiteLaserMat);
            laser.position.set(x * 0.56, 1.95 + angle * 2.2, z);
            laser.rotation.z = x < 0 ? angle : -angle;
            scene.add(addBloomMesh(laser));
            laserBeams.push(laser);
          }
        });
      }
    }

    // =========================================================================
    // REVEAL ARCH SCREEN (Z = -11.0): Flag -> Position -> Season
    // =========================================================================
    const gateCanvas = document.createElement('canvas');
    gateCanvas.width = 640;
    gateCanvas.height = 400;
    const gateCtx = gateCanvas.getContext('2d')!;
    const gateTex = new THREE.CanvasTexture(gateCanvas);
    gateTex.colorSpace = THREE.SRGBColorSpace;
    const gateMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(6.1, 3.85),
      new THREE.MeshBasicMaterial({ map: gateTex }),
    );
    gateMesh.position.set(0, 1.92, -11.0);
    scene.add(gateMesh);

    const loadedFlagImg = new Image();
    let lastGateMode = '';
    const updateGateCanvas = (mode: string) => {
      if (mode === lastGateMode) return;
      lastGateMode = mode;
      gateCtx.clearRect(0, 0, 640, 400);

      const bg = gateCtx.createRadialGradient(320, 200, 30, 320, 200, 360);
      if (mode === 'flag') {
        bg.addColorStop(0, '#1e293b');
        bg.addColorStop(0.75, '#0f172a');
        bg.addColorStop(1, '#040710');
      } else {
        bg.addColorStop(0, '#e2e8f0');
        bg.addColorStop(0.75, '#cbd5e1');
        bg.addColorStop(1, '#94a3b8');
      }
      gateCtx.fillStyle = bg;
      gateCtx.fillRect(0, 0, 640, 400);

      if (mode === 'flag') {
        if (loadedFlagImg.complete && loadedFlagImg.naturalWidth > 0) {
          gateCtx.shadowColor = 'rgba(0,0,0,0.45)';
          gateCtx.shadowBlur = 24;
          gateCtx.drawImage(loadedFlagImg, 140, 76, 360, 240);
          gateCtx.shadowBlur = 0;
        } else {
          gateCtx.fillStyle = '#f8fafc';
          gateCtx.font = '900 88px "Barlow Condensed", sans-serif';
          gateCtx.textAlign = 'center';
          gateCtx.textBaseline = 'middle';
          gateCtx.fillText(card.nation.toUpperCase(), 320, 200);
        }
      } else if (mode === 'position') {
        gateCtx.fillStyle = '#090d16';
        gateCtx.font = '900 225px "Barlow Condensed", sans-serif';
        gateCtx.textAlign = 'center';
        gateCtx.textBaseline = 'middle';
        gateCtx.fillText(card.position.toUpperCase(), 320, 212);
      } else if (mode === 'season') {
        gateCtx.strokeStyle = theme.accentHex;
        gateCtx.fillStyle = '#0f172a';
        gateCtx.lineWidth = 12;
        gateCtx.beginPath();
        gateCtx.moveTo(320, 44);
        gateCtx.lineTo(445, 86);
        gateCtx.lineTo(430, 260);
        gateCtx.lineTo(320, 352);
        gateCtx.lineTo(210, 260);
        gateCtx.lineTo(195, 86);
        gateCtx.closePath();
        gateCtx.fill();
        gateCtx.stroke();

        gateCtx.fillStyle = theme.accentHex;
        gateCtx.font = 'italic 900 96px "Barlow Condensed", sans-serif';
        gateCtx.textAlign = 'center';
        gateCtx.textBaseline = 'middle';
        gateCtx.fillText(frameInfo.tag, 320, 198);
      }
      gateTex.needsUpdate = true;
    };
    loadedFlagImg.onload = () => {
      if (lastGateMode === 'flag') {
        lastGateMode = '';
        updateGateCanvas('flag');
      }
    };
    if (flagUrl) loadedFlagImg.src = flagUrl;
    updateGateCanvas('white');

    // =========================================================================
    // ZONE 3: Nighttime Stadium Pitch + Truss + Pedestal + Curved Wing LEDs
    // =========================================================================
    const turf = new THREE.Mesh(
      new THREE.PlaneGeometry(54, 36),
      new THREE.MeshStandardMaterial({ color: '#14532d', roughness: 0.92 }),
    );
    turf.rotation.x = -Math.PI / 2;
    turf.position.set(0, -0.01, -24);
    scene.add(turf);

    const stands = new THREE.Mesh(
      new THREE.CylinderGeometry(28, 22, 11, 36, 1, true, Math.PI * 0.55, Math.PI * 0.9),
      new THREE.MeshStandardMaterial({ color: '#090e1c', roughness: 0.85, side: THREE.BackSide }),
    );
    stands.position.set(0, 5.2, -16);
    scene.add(stands);

    const trussMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.9, roughness: 0.25 });
    const topTruss = new THREE.Mesh(new THREE.BoxGeometry(16.5, 0.35, 0.35), trussMat);
    topTruss.position.set(0, 6.2, -23.5);
    scene.add(topTruss);
    [-8.1, 8.1].forEach((x) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 6.4, 0.35), trussMat);
      pillar.position.set(x, 3.1, -23.5);
      scene.add(pillar);
    });

    const volConeMat = new THREE.MeshBasicMaterial({
      color: theme.beamColor,
      transparent: true,
      opacity: 0.085,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const volCones: THREE.Mesh[] = [];
    for (let i = -3; i <= 3; i++) {
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), neonCyanMat);
      lamp.position.set(i * 2.0, 6.0, -23.2);
      scene.add(addBloomMesh(lamp));

      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.85, 11.5, 24, 1, true), volConeMat);
      cone.position.set(i * 1.6, 1.2, -20.5);
      cone.rotation.z = i * 0.14;
      cone.rotation.x = 0.22;
      scene.add(cone);
      volCones.push(cone);
    }

    const pedRimTex = makePedestalRimTexture(frameInfo.tag, theme);
    const pedestal = new THREE.Mesh(
      new THREE.CylinderGeometry(2.6, 2.78, 0.36, 64),
      [
        new THREE.MeshStandardMaterial({ map: pedRimTex, metalness: 0.72, roughness: 0.2 }),
        new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.85, roughness: 0.15 }),
        new THREE.MeshStandardMaterial({ color: '#0f172a' }),
      ],
    );
    pedestal.position.set(0, 0.18, -21.5);
    scene.add(pedestal);

    const pedRing = new THREE.Mesh(
      new THREE.RingGeometry(2.58, 2.74, 64),
      new THREE.MeshBasicMaterial({ color: theme.accentHex, side: THREE.DoubleSide }),
    );
    pedRing.rotation.x = -Math.PI / 2;
    pedRing.position.set(0, 0.37, -21.5);
    scene.add(addBloomMesh(pedRing));

    const silhouetteMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.0, 2.85),
      new THREE.MeshBasicMaterial({
        color: theme.accentHex,
        transparent: true,
        opacity: 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    silhouetteMesh.position.set(0, 2.15, -21.2);
    scene.add(addBloomMesh(silhouetteMesh));

    // Left & Right Curved Wing LEDs
    const leftWingCanvas = document.createElement('canvas');
    leftWingCanvas.width = 768;
    leftWingCanvas.height = 512;
    const leftWingCtx = leftWingCanvas.getContext('2d')!;
    const leftWingTex = new THREE.CanvasTexture(leftWingCanvas);
    leftWingTex.colorSpace = THREE.SRGBColorSpace;

    const rightWingCanvas = document.createElement('canvas');
    rightWingCanvas.width = 768;
    rightWingCanvas.height = 512;
    const rightWingCtx = rightWingCanvas.getContext('2d')!;
    const rightWingTex = new THREE.CanvasTexture(rightWingCanvas);
    rightWingTex.colorSpace = THREE.SRGBColorSpace;

    drawWingScreenCanvas(leftWingCtx, 'logo', card, frameInfo.tag, theme);
    drawWingScreenCanvas(rightWingCtx, 'logo', card, frameInfo.tag, theme);
    leftWingTex.needsUpdate = true;
    rightWingTex.needsUpdate = true;

    const leftWing = new THREE.Mesh(
      new THREE.CylinderGeometry(8.6, 8.6, 4.3, 32, 1, true, Math.PI * 0.66, Math.PI * 0.27),
      new THREE.MeshBasicMaterial({ map: leftWingTex, side: THREE.BackSide }),
    );
    leftWing.position.set(0, 2.45, -21.5);
    scene.add(leftWing);

    const rightWing = new THREE.Mesh(
      new THREE.CylinderGeometry(8.6, 8.6, 4.3, 32, 1, true, Math.PI * 1.07, Math.PI * 0.27),
      new THREE.MeshBasicMaterial({ map: rightWingTex, side: THREE.BackSide }),
    );
    rightWing.position.set(0, 2.45, -21.5);
    scene.add(rightWing);

    // =========================================================================
    // THREE.QUARKS AAA GPU PARTICLE VFX SYSTEMS (Shatter, Tunnel Pyro, Fireworks, Confetti)
    // =========================================================================
    const batchRenderer = new BatchedRenderer();
    scene.add(batchRenderer);

    const glowTex = makeGlowParticleTexture('rgba(255,255,255,1)', 'rgba(255,180,60,0.45)');
    const cyanSparkTex = makeGlowParticleTexture('rgba(255,255,255,1)', 'rgba(56,189,248,0.65)');

    // 1. Pack Shatter Energy Burst (triggers at burst_flash!)
    const shatterPS = new ParticleSystem({
      duration: 1.4,
      looping: false,
      shape: new SphereEmitter({ radius: 0.7 }),
      startLife: new IntervalValue(0.6, 1.1),
      startSpeed: new IntervalValue(6, 15),
      startSize: new IntervalValue(0.18, 0.55),
      startColor: new ColorRange(new Vector4(0.2, 0.9, 1, 1), new Vector4(0.75, 1, 0.2, 1)),
      emissionOverTime: new ConstantValue(0),
      emissionBursts: [{ time: 0, count: new ConstantValue(90), cycle: 1, interval: 0.01, probability: 1 }],
      renderMode: RenderMode.StretchedBillBoard,
      material: new THREE.MeshBasicMaterial({
        map: cyanSparkTex,
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
      autoDestroy: false,
    });
    shatterPS.emitter.position.set(0, 1.85, 16.0);
    shatterPS.pause();
    batchRenderer.addSystem(shatterPS);
    scene.add(shatterPS.emitter);

    // 2. Dual Tunnel Floor Pyro Jets (Z = 8.2, Left & Right)
    const makeFireJet = (x: number, z: number) => {
      const ps = new ParticleSystem({
        duration: 2.2,
        looping: true,
        shape: new ConeEmitter({ radius: 0.25, angle: 0.28 }),
        startLife: new IntervalValue(0.5, 0.95),
        startSpeed: new IntervalValue(4.2, 7.5),
        startSize: new IntervalValue(0.65, 1.25),
        startColor: new ConstantColor(new Vector4(1, 0.72, 0.2, 0.95)),
        emissionOverTime: new ConstantValue(34),
        behaviors: [
          new ColorOverLife(
            new Gradient(
              [
                [new QuarksVector3(1, 0.85, 0.35), 0],
                [new QuarksVector3(0.92, 0.25, 0.04), 1],
              ],
              [
                [1, 0],
                [0, 1],
              ],
            ),
          ),
          new SizeOverLife(new PiecewiseBezier([[new Bezier(0.6, 1.2, 1.4, 0.2), 0]])),
        ],
        renderMode: RenderMode.BillBoard,
        material: new THREE.MeshBasicMaterial({
          map: glowTex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      });
      ps.emitter.position.set(x, 0.1, z);
      ps.emitter.rotation.z = x < 0 ? -0.25 : 0.25;
      ps.pause();
      batchRenderer.addSystem(ps);
      scene.add(ps.emitter);
      return ps;
    };
    const tunnelLeftFire = makeFireJet(-2.45, 8.0);
    const tunnelRightFire = makeFireJet(2.45, 8.0);
    const stageLeftFire = makeFireJet(-5.8, -19.2);
    const stageRightFire = makeFireJet(5.8, -19.2);

    // 3. Stage Gold & Lime Confetti Shower
    const confettiPS = new ParticleSystem({
      duration: 5,
      looping: true,
      shape: new ConeEmitter({ radius: 7.5, angle: 0.2 }),
      startLife: new IntervalValue(2.5, 4.2),
      startSpeed: new IntervalValue(1.5, 3.4),
      startSize: new IntervalValue(0.12, 0.22),
      startColor: new ColorRange(new Vector4(0.78, 1, 0, 1), new Vector4(1, 0.88, 0.2, 1)),
      emissionOverTime: new ConstantValue(55),
      behaviors: [new ApplyForce(new QuarksVector3(0, -1, 0), new ConstantValue(2.5))],
      renderMode: RenderMode.BillBoard,
      material: new THREE.MeshBasicMaterial({ color: '#ffffff', side: THREE.DoubleSide }),
    });
    confettiPS.emitter.position.set(0, 7.6, -18.5);
    confettiPS.emitter.rotation.x = Math.PI;
    confettiPS.pause();
    batchRenderer.addSystem(confettiPS);
    scene.add(confettiPS.emitter);

    // =========================================================================
    // REAL 3D FOOTBALLER
    // =========================================================================
    let footballer: Footballer | null = null;
    let disposed = false;
    const celebrationGesture =
      card.player_id % 3 === 0 ? OG.FistPump : card.player_id % 3 === 1 ? OG.ArmsUp : OG.PointSky;

    void getSharedCharacterAssets().then((assets) => {
      if (disposed) return;
      const kitSpec = {
        shirt: theme.kitPrimary,
        shirt2: theme.kitSecondary,
        shorts: '#0f172a',
        socks: theme.kitPrimary,
        trim: '#ffffff',
        boots: '#111111',
        gloves: '#f8fafc',
        pattern: 'sleeves' as const,
        keeper: card.position === 'GK',
      };
      const playerLastName = (card.name.split(' ').slice(-1)[0] || card.name).toUpperCase();
      const playerNum = Math.max(1, (card.player_id * 7) % 99);
      const atlas = createKitAtlas(
        [playerLastName],
        [playerNum],
        '#ffffff',
        '#090d16',
        { primary: theme.kitPrimary, secondary: theme.kitSecondary, short: frameInfo.tag.slice(0, 4) },
      );
      const fb = new Footballer(
        assets,
        kitSpec,
        atlas,
        0,
        {
          body: 'm',
          skin: card.player_id % 3 === 0 ? 'dark' : 'light',
          skinTint: '#ffffff',
          hair: 'Hair_SimpleParted',
          beard: card.player_id % 2 === 0,
          hairColour: '#1e1b18',
          height: 1.0,
          build: 1.0,
        },
        card.player_id,
      );
      fb.root.position.set(-0.2, 0, -23.5);
      scene.add(fb.root);
      footballer = fb;
    });

    const pose: PoseInput = {
      anim: Anim.Locomotion,
      animTime: 0,
      speed: 3.6,
      lean: 0,
      mood: 1,
      y: 0,
      diveSide: 0,
      isGK: card.position === 'GK',
      sprint: false,
      hasBall: false,
      gait: 0,
      fwd: 3.6,
      lat: 0,
      accFwd: 0,
      accLat: 0,
      touchAge: 10,
      touchFoot: 1,
      kickFoot: 1,
      gesture: celebrationGesture,
      reach: null,
    };

    // =========================================================================
    // GSAP CINEMA CAMERA TIMELINE (Authentic FC Online Speed Curves & FOV!)
    // =========================================================================
    const camRig = { x: 0, y: 1.95, z: 25.6, fov: 44, lookY: 1.85 };
    const camTl = gsap.timeline({ defaults: { ease: 'power2.inOut' } });
    camTl
      .to(camRig, { z: 23.2, duration: 2.4, ease: 'power1.inOut' }) // Inspect pack
      .to(camRig, { z: 20.5, fov: 47, duration: 1.0, ease: 'power2.in' }) // Charge
      .to(camRig, { z: 14.5, fov: 53, duration: 0.35, ease: 'expo.in' }) // Burst through portal
      .to(camRig, { z: 9.2, fov: 48, duration: 1.85, ease: 'power2.out' }) // Cruise tunnel fire
      .to(camRig, { z: 0.5, fov: 45, duration: 1.8, ease: 'power2.inOut' }) // Reveal Nation Flag
      .to(camRig, { z: -3.4, duration: 1.65, ease: 'power2.inOut' }) // Reveal Position
      .to(camRig, { z: -6.4, duration: 1.65, ease: 'power2.inOut' }) // Reveal Season Crest
      .to(camRig, { z: -10.4, fov: 52, duration: 0.35, ease: 'expo.in' }) // Exit flash punch
      .to(camRig, { z: -12.8, y: 1.82, fov: 45, duration: 3.05, ease: 'power3.out' }); // Pitch Hero Shot

    const onResize = () => {
      if (!container || disposed) return;
      const nw = container.clientWidth || window.innerWidth;
      const nh = container.clientHeight || window.innerHeight;
      camera.aspect = nw / Math.max(1, nh);
      camera.updateProjectionMatrix();
      renderer.setSize(nw, nh);
      composer.setSize(nw, nh);
    };
    window.addEventListener('resize', onResize);

    const clock = new THREE.Clock();
    let rafId = 0;
    let lastPhaseSeen: StagePhase | '' = '';
    let lastWingSwap = -1;
    let revealStartedAt = -1;

    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;
      const p = phaseRef.current;

      // Trigger three.quarks VFX cleanly on phase transitions
      if (p !== lastPhaseSeen) {
        lastPhaseSeen = p;
        if (p === 'burst_flash') {
          shatterPS.restart();
        }
        if (p === 'tunnel_fire') {
          tunnelLeftFire.play();
          tunnelRightFire.play();
        } else if (p === 'position' || p === 'reveal') {
          tunnelLeftFire.pause();
          tunnelRightFire.pause();
        }
        if (p === 'walkout') {
          confettiPS.play();
        }
        if (p === 'reveal') {
          stageLeftFire.play();
          stageRightFire.play();
          confettiPS.play();
          camTl.progress(1);
        }
      }

      // 1. Pack Float & Glow
      packMesh.visible = p === 'pack' || p === 'pack_charge';
      packMesh.rotation.y = Math.sin(t * 1.8) * 0.14;
      packMesh.position.y = 1.85 + Math.sin(t * 2.5) * 0.06;

      const coreMat = packCoreMesh.material as THREE.MeshBasicMaterial;
      coreMat.opacity = p === 'pack_charge' ? 0.45 + Math.sin(t * 12) * 0.25 : 0;

      // 2. Side Lasers
      const laserActive = p === 'flag' || p === 'position' || p === 'season';
      laserBeams.forEach((beam, i) => {
        beam.visible = laserActive;
        if (laserActive) {
          (beam.material as THREE.MeshBasicMaterial).opacity = 0.22 + 0.24 * Math.sin(t * 6 + i * 0.6);
        }
      });

      // 3. Reveal Arch Screen
      if (p === 'flag' || p === 'position' || p === 'season') {
        updateGateCanvas(p);
      }
      gateMesh.visible = p !== 'walkout' && p !== 'reveal';

      // 4. Apply GSAP Cinema Camera Rig
      camera.position.set(
        p === 'reveal' ? Math.sin(t * 0.42) * 0.32 : camRig.x,
        camRig.y,
        camRig.z,
      );
      if (Math.abs(camera.fov - camRig.fov) > 0.05) {
        camera.fov = camRig.fov;
        camera.updateProjectionMatrix();
      }
      camera.lookAt(0, camRig.lookY, -21.5);

      // 5. Stage & Wing Screen Swapping
      silhouetteMesh.visible = p === 'walkout';
      if (p === 'walkout') {
        const pulse = 1 + Math.sin(t * 8) * 0.04;
        silhouetteMesh.scale.set(pulse, pulse, 1);
      }

      if (p === 'reveal') {
        if (revealStartedAt < 0) revealStartedAt = t;
        const swapState = Math.floor((t - revealStartedAt) / 3.4) % 2;
        if (swapState !== lastWingSwap) {
          lastWingSwap = swapState;
          drawWingScreenCanvas(leftWingCtx, swapState === 0 ? 'stats' : 'price', card, frameInfo.tag, theme);
          drawWingScreenCanvas(rightWingCtx, swapState === 0 ? 'price' : 'stats', card, frameInfo.tag, theme);
          leftWingTex.needsUpdate = true;
          rightWingTex.needsUpdate = true;
        }
        if (t - revealStartedAt > 3.2) {
          stageLeftFire.pause();
          stageRightFire.pause();
        }
      }

      volCones.forEach((cone, i) => {
        cone.rotation.z = (i - 3) * 0.14 + Math.sin(t * 0.8 + i) * 0.06;
      });

      // 6. 3D Footballer Walkout -> Celebrate
      if (footballer) {
        if (p === 'walkout') {
          footballer.root.position.z += (-18.4 - footballer.root.position.z) * 0.028;
          footballer.root.position.x += (-1.75 - footballer.root.position.x) * 0.025;
          footballer.root.rotation.y = 0.28;
          pose.anim = Anim.Locomotion;
          pose.speed = 3.4;
          pose.fwd = 3.4;
          pose.gait += dt * 8.2;
          pose.animTime += dt;
        } else if (p === 'reveal') {
          footballer.root.position.z += (-18.2 - footballer.root.position.z) * 0.045;
          footballer.root.position.x += (-1.85 - footballer.root.position.x) * 0.045;
          footballer.root.rotation.y = 0.22 + Math.sin(t * 1.0) * 0.1;
          pose.anim = Anim.Celebrate;
          pose.speed = 0;
          pose.fwd = 0;
          pose.gesture = celebrationGesture;
          pose.animTime += dt;
        }
        footballer.update(pose, dt, camera.position.distanceTo(footballer.root.position));
      }

      batchRenderer.update(dt);
      composer.render(dt);
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      camTl.kill();
      window.removeEventListener('resize', onResize);
      footballer?.dispose();
      mirrorFloor.dispose();
      envRT.dispose();
      composer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [card, frameInfo.src, frameInfo.tag, flagUrl, theme]);

  return createPortal(
    <div className="fixed inset-0 z-[9999] overflow-hidden bg-[#040710] text-white select-none">
      <div ref={canvasHostRef} className="absolute inset-0" />

      {/* Top-Left Broadcast Header */}
      <div className="pointer-events-none absolute top-4 left-5 z-30 flex items-center gap-2">
        <span className="fco-skew bg-[#C8FF00] px-3 py-0.5 font-display text-xs font-black tracking-widest text-[#070B14] uppercase">
          FC RON ONLINE
        </span>
        <span className="rounded bg-black/55 px-2.5 py-0.5 font-display text-sm font-bold tracking-wider text-slate-200 uppercase backdrop-blur-sm">
          Gói 25 {frameInfo.tag} đang mở
        </span>
      </div>

      {/* Top-Right Close Button */}
      {phase === 'reveal' && (
        <button
          type="button"
          onClick={() => {
            lobbyAudio.playClick();
            onFinish();
          }}
          className="absolute top-4 right-5 z-40 flex h-10 w-10 items-center justify-center rounded-full border border-white/25 bg-black/60 font-display text-xl font-black text-white backdrop-blur hover:border-[#C8FF00] hover:text-[#C8FF00]"
          aria-label="Đóng"
        >
          ✕
        </button>
      )}

      {/* Skip Button [SPACE] */}
      {phase !== 'reveal' && (
        <button
          type="button"
          onClick={() => {
            lobbyAudio.playClick();
            setPhase('reveal');
          }}
          className="absolute right-6 bottom-5 z-40 rounded border border-white/30 bg-black/70 px-3.5 py-1.5 font-display text-sm font-black tracking-wider text-slate-200 uppercase backdrop-blur hover:border-[#C8FF00] hover:text-[#C8FF00]"
        >
          [SPACE] Bỏ qua
        </button>
      )}

      {/* Crisp Subtle Flash Dissolve */}
      {(phase === 'burst_flash' || phase === 'exit_flash') && (
        <div className="pointer-events-none absolute inset-0 z-30 bg-[radial-gradient(circle,_rgba(255,255,255,0.65)_0%,_rgba(56,189,248,0.25)_55%,_transparent_88%)]" />
      )}

      {/* Grand Reveal */}
      {phase === 'reveal' && (
        <div className="pointer-events-none absolute inset-0 z-30 flex flex-col items-center justify-between py-12">
          <div />

          <div className="pointer-events-auto flex flex-col items-center drop-shadow-[0_0_45px_rgba(250,204,21,0.45)]">
            <PremiumPlayerCard card={card} size="lg" />
          </div>

          <div className="pointer-events-auto flex items-center gap-3">
            <button
              type="button"
              onMouseEnter={() => lobbyAudio.playHover()}
              onClick={() => {
                lobbyAudio.playClick();
                onFinish();
              }}
              className="fco-btn-neon font-display px-12 py-2.5 text-2xl font-black tracking-widest uppercase shadow-[0_0_28px_rgba(200,255,0,0.45)]"
            >
              NHẬN THẺ VÀO KHO
            </button>
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
