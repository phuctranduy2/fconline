import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { getSharedCharacterAssets } from '../engine/render/characters/assets';
import { Footballer } from '../engine/render/characters/footballer';
import { createKitAtlas } from '../engine/render/characters/kitMaterial';
import type { PoseInput } from '../engine/render/playerModel';
import { Anim } from '../engine/sim/player';

interface Lobby3DStageProps {
  primaryColor?: string;
  secondaryColor?: string;
}

/**
 * Sân khấu 3D thời gian thực phía sau Sảnh chính (MainLobby):
 * - Sử dụng Footballer thật của engine (áo đấu theo màu CLB, tóc, animation Idle_Loop)
 * - Hậu kỳ UnrealBloomPass + đèn pha volumetric + bệ tròn neon chuẩn FC Online
 * - Camera lia mượt theo vị trí chuột tạo chiều sâu 3D
 */
export function Lobby3DStage({ primaryColor = '#1d4ed8', secondaryColor = '#C8FF00' }: Lobby3DStageProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#050914');
    scene.fog = new THREE.FogExp2('#050914', 0.082);

    const camera = new THREE.PerspectiveCamera(38, width / Math.max(1, height), 0.1, 60);
    camera.position.set(0, 1.5, 4.9);
    camera.lookAt(0, 1.05, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.96;
    container.appendChild(renderer.domElement);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.25, 0.22, 0.96);
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());

    // Stadium Night Lighting + Club Rim Lights
    scene.add(new THREE.AmbientLight('#8fb3e8', 0.65));

    const keyLight = new THREE.SpotLight('#fff8e6', 38, 22, Math.PI / 4, 0.5, 1.3);
    keyLight.position.set(2.2, 5.5, 4.2);
    scene.add(keyLight);

    const leftRim = new THREE.PointLight('#00E5FF', 18, 14);
    leftRim.position.set(-2.8, 2.3, -1.6);
    scene.add(leftRim);

    const rightRim = new THREE.PointLight(secondaryColor || '#C8FF00', 16, 14);
    rightRim.position.set(2.9, 2.1, -1.5);
    scene.add(rightRim);

    // Reflective Dark Stadium Floor + HDR Blooming Neon Rings
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(8.5, 48),
      new THREE.MeshStandardMaterial({
        color: '#080E1E',
        roughness: 0.28,
        metalness: 0.72,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    scene.add(floor);

    const innerRing = new THREE.Mesh(
      new THREE.RingGeometry(1.08, 1.18, 64),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#00E5FF').multiplyScalar(1.2),
        side: THREE.DoubleSide,
      }),
    );
    innerRing.rotation.x = -Math.PI / 2;
    innerRing.position.y = 0.012;
    scene.add(innerRing);

    const outerRing = new THREE.Mesh(
      new THREE.RingGeometry(1.72, 1.78, 64),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(secondaryColor || '#C8FF00').multiplyScalar(1.15),
        side: THREE.DoubleSide,
      }),
    );
    outerRing.rotation.x = -Math.PI / 2;
    outerRing.position.y = 0.014;
    scene.add(outerRing);

    // Volumetric Stadium Light Cones Behind Captain
    const coneMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.075,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const cones: THREE.Mesh[] = [];
    for (const x of [-2.2, 0, 2.2]) {
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 7.5, 20, 1, true), coneMat);
      cone.position.set(x, 2.2, -3.2);
      cone.rotation.z = x * 0.09;
      scene.add(cone);
      cones.push(cone);
    }

    // Floating Stadium Spark Particles
    const partCount = 140;
    const positions = new Float32Array(partCount * 3);
    for (let i = 0; i < partCount; i++) {
      positions[i * 3] = (Math.random() - 0.5) * 10;
      positions[i * 3 + 1] = Math.random() * 4.5 + 0.1;
      positions[i * 3 + 2] = (Math.random() - 0.5) * 6 - 1.2;
    }
    const partGeo = new THREE.BufferGeometry();
    partGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const particles = new THREE.Points(
      partGeo,
      new THREE.PointsMaterial({
        color: '#7dd3fc',
        size: 0.04,
        transparent: true,
        opacity: 0.6,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    );
    scene.add(particles);

    // Load Real Engine 3D Footballer wearing Club Colors
    let captain: Footballer | null = null;
    let disposed = false;
    void getSharedCharacterAssets().then((assets) => {
      if (disposed) return;
      const kitSpec = {
        shirt: primaryColor || '#1d4ed8',
        shirt2: secondaryColor || '#C8FF00',
        shorts: '#0f172a',
        socks: primaryColor || '#1d4ed8',
        trim: '#ffffff',
        boots: '#111111',
        gloves: '#f8fafc',
        pattern: 'sleeves' as const,
        keeper: false,
      };
      const atlas = createKitAtlas(
        ['CAPTAIN'],
        [10],
        '#ffffff',
        '#090d16',
        { primary: primaryColor || '#1d4ed8', secondary: secondaryColor || '#C8FF00', short: 'FCR' },
      );
      const fb = new Footballer(
        assets,
        kitSpec,
        atlas,
        0,
        {
          body: 'm',
          skin: 'light',
          skinTint: '#ffffff',
          hair: 'Hair_SimpleParted',
          beard: true,
          hairColour: '#1e1b18',
          height: 1.0,
          build: 1.0,
        },
        7,
      );
      fb.root.position.set(0, 0, -0.35);
      fb.root.rotation.y = 0.14;
      scene.add(fb.root);
      captain = fb;
    });

    const idlePose: PoseInput = {
      anim: Anim.Locomotion,
      animTime: 0,
      speed: 0,
      lean: 0,
      mood: 0.6,
      y: 0,
      diveSide: 0,
      isGK: false,
      sprint: false,
      hasBall: false,
      gait: 0,
      fwd: 0,
      lat: 0,
      accFwd: 0,
      accLat: 0,
      touchAge: 10,
      touchFoot: 1,
      kickFoot: 1,
      reach: null,
    };

    const targetMouse = { x: 0, y: 0 };
    const onPointerMove = (e: PointerEvent) => {
      targetMouse.x = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
      targetMouse.y = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      composer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const clock = new THREE.Clock();
    const animate = () => {
      if (disposed) return;
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.05, clock.getDelta());
      const t = clock.elapsedTime;

      camera.position.x += (targetMouse.x * 0.55 - camera.position.x) * 0.04;
      camera.position.y += (1.5 - targetMouse.y * 0.16 - camera.position.y) * 0.04;
      camera.lookAt(0, 1.05, -0.2);

      if (captain) {
        captain.root.rotation.y = 0.12 + Math.sin(t * 0.5) * 0.16;
        idlePose.animTime += dt;
        captain.update(idlePose, dt, camera.position.distanceTo(captain.root.position));
      }

      cones.forEach((c, i) => {
        c.rotation.z = (i - 1) * 0.18 + Math.sin(t * 0.7 + i) * 0.06;
      });
      innerRing.rotation.z = t * 0.25;
      outerRing.rotation.z = -t * 0.15;
      particles.rotation.y = t * 0.04;

      composer.render();
    };
    rafId = requestAnimationFrame(animate);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('resize', onResize);
      captain?.dispose();
      composer.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [primaryColor, secondaryColor]);

  return (
    <div
      ref={hostRef}
      className="pointer-events-none fixed inset-0 z-0 opacity-85"
      aria-hidden="true"
    />
  );
}
