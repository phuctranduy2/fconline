import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';

export interface RiggedBoneMap {
  pelvis: THREE.Bone | null;
  spine: THREE.Bone | null;
  neck: THREE.Bone | null;
  head: THREE.Bone | null;
  thighL: THREE.Bone | null;
  thighR: THREE.Bone | null;
  calfL: THREE.Bone | null;
  calfR: THREE.Bone | null;
  footL: THREE.Bone | null;
  footR: THREE.Bone | null;
  upperArmL: THREE.Bone | null;
  upperArmR: THREE.Bone | null;
  lowerArmL: THREE.Bone | null;
  lowerArmR: THREE.Bone | null;
  restQuats: Map<THREE.Bone, THREE.Quaternion>;
  restPelvisY: number;
}

export interface ProceduralPoseInput {
  speed: number;
  maxSpeed: number;
  isSprinting: boolean;
  bankAngle: number; // lateral steering delta (-1..1)
  kickPhase: number; // > 0 during kick follow-through
  tacklePhase: number; // > 0 during slide tackle
  ballWorldPos: THREE.Vector3;
  playerWorldPos: THREE.Vector3;
  facingRad: number;
}

const loader = new GLTFLoader();
const glbTemplateCache = new Map<string, Promise<THREE.Group>>();

export function loadFootballerTemplate(glbUrl = '/assets/player.glb'): Promise<THREE.Group> {
  const cached = glbTemplateCache.get(glbUrl);
  if (cached) return cached;
  const promise = new Promise<THREE.Group>((resolve, reject) => {
    loader.load(
      glbUrl,
      (gltf) => resolve(gltf.scene),
      undefined,
      (err) => reject(err),
    );
  });
  glbTemplateCache.set(glbUrl, promise);
  return promise;
}

function findBone(bones: THREE.Bone[], patterns: RegExp[]): THREE.Bone | null {
  for (const pat of patterns) {
    const match = bones.find((b) => pat.test(b.name.toLowerCase()));
    if (match) return match;
  }
  return null;
}

/**
 * Tự động quét tên xương chân/tay/cột sống/cổ trong file .glb và lưu trạng thái Rest Pose.
 */
export function scanRigBones(root: THREE.Object3D): RiggedBoneMap {
  const bones: THREE.Bone[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      bones.push(obj as THREE.Bone);
    }
  });

  const map: RiggedBoneMap = {
    pelvis: findBone(bones, [/pelvis/, /^hips$/, /mixamorig.*hips/, /bip01_pelvis/]),
    spine: findBone(bones, [/spine_02/, /spine_01/, /^spine$/, /mixamorig.*spine/]),
    neck: findBone(bones, [/neck_01/, /^neck$/, /mixamorig.*neck/]),
    head: findBone(bones, [/^head$/, /mixamorig.*head/, /bip01_head/]),
    thighL: findBone(bones, [/thigh_l/, /leftupleg/, /thigh\.l/, /bip01_l_thigh/]),
    thighR: findBone(bones, [/thigh_r/, /rightupleg/, /thigh\.r/, /bip01_r_thigh/]),
    calfL: findBone(bones, [/calf_l/, /leftleg/, /shin\.l/, /bip01_l_calf/]),
    calfR: findBone(bones, [/calf_r/, /rightleg/, /shin\.r/, /bip01_r_calf/]),
    footL: findBone(bones, [/foot_l/, /leftfoot/, /bip01_l_foot/]),
    footR: findBone(bones, [/foot_r/, /rightfoot/, /bip01_r_foot/]),
    upperArmL: findBone(bones, [/upperarm_l/, /leftarm/, /bip01_l_upperarm/]),
    upperArmR: findBone(bones, [/upperarm_r/, /rightarm/, /bip01_r_upperarm/]),
    lowerArmL: findBone(bones, [/lowerarm_l/, /leftforearm/, /bip01_l_forearm/]),
    lowerArmR: findBone(bones, [/lowerarm_r/, /rightforearm/, /bip01_r_forearm/]),
    restQuats: new Map(),
    restPelvisY: 0,
  };

  for (const b of bones) {
    map.restQuats.set(b, b.quaternion.clone());
  }
  if (map.pelvis) map.restPelvisY = map.pelvis.position.y;
  return map;
}

const tmpEuler = new THREE.Euler();
const tmpQuat = new THREE.Quaternion();

function blendBoneEuler(
  bone: THREE.Bone | null,
  restMap: Map<THREE.Bone, THREE.Quaternion>,
  rx: number,
  ry: number,
  rz: number,
  alpha: number,
): void {
  if (!bone) return;
  const rest = restMap.get(bone);
  if (!rest) return;
  tmpEuler.set(rx, ry, rz, 'XYZ');
  tmpQuat.setFromEuler(tmpEuler);
  const target = rest.clone().multiply(tmpQuat);
  bone.quaternion.slerp(target, alpha);
}

/**
 * Nhân bản model .glb chuẩn chỉ với SkeletonUtils.clone(), đồng thời điều khiển chuyển động
 * xương hoàn toàn bằng toán học (Math.sin + lerp): chạy, bẻ lái banking, chúi người sprint,
 * xoay cổ nhìn bóng, vung chân sút & xoạc bóng.
 */
export class ProceduralFootballerRig {
  readonly root: THREE.Group;
  readonly ringMesh: THREE.Mesh;
  private boneMap: RiggedBoneMap | null = null;
  private stridePhase = Math.random() * Math.PI * 2;
  private smoothBank = 0;
  private smoothLean = 0;
  private smoothHeadYaw = 0;
  private fallbackLegs: { legL: THREE.Mesh; legR: THREE.Mesh; torso: THREE.Mesh } | null = null;

  constructor(opts: {
    primaryColor: string;
    secondaryColor: string;
    isKeeper: boolean;
    glbUrl?: string;
    scale?: number;
  }) {
    this.root = new THREE.Group();

    const ringGeo = new THREE.RingGeometry(0.42, 0.56, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.0,
      side: THREE.DoubleSide,
    });
    this.ringMesh = new THREE.Mesh(ringGeo, ringMat);
    this.ringMesh.position.y = 0.03;
    this.root.add(this.ringMesh);

    // Lightweight immediate fallback capsule body until GLB finishes loading
    const shirtCol = opts.isKeeper ? '#facc15' : opts.primaryColor;
    const shortCol = opts.isKeeper ? '#111827' : opts.secondaryColor;
    const torso = new THREE.Mesh(
      new THREE.CylinderGeometry(0.20, 0.17, 0.65, 10),
      new THREE.MeshStandardMaterial({ color: shirtCol, roughness: 0.55 }),
    );
    torso.position.y = 1.08;
    torso.castShadow = true;
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.14, 12, 10),
      new THREE.MeshStandardMaterial({ color: '#e2b185', roughness: 0.65 }),
    );
    head.position.y = 1.56;
    const legGeo = new THREE.CylinderGeometry(0.075, 0.06, 0.72, 8);
    const legMat = new THREE.MeshStandardMaterial({ color: shortCol, roughness: 0.7 });
    const legL = new THREE.Mesh(legGeo, legMat);
    legL.position.set(-0.11, 0.38, 0);
    const legR = new THREE.Mesh(legGeo, legMat);
    legR.position.set(0.11, 0.38, 0);
    const fbGroup = new THREE.Group();
    fbGroup.add(torso, head, legL, legR);
    this.root.add(fbGroup);
    this.fallbackLegs = { legL, legR, torso };

    void loadFootballerTemplate(opts.glbUrl ?? '/assets/player.glb')
      .then((tpl) => {
        const clone = SkeletonUtils.clone(tpl) as THREE.Group;
        clone.scale.setScalar(opts.scale ?? 1.0);
        const kitMat = new THREE.MeshStandardMaterial({
          color: shirtCol,
          roughness: 0.58,
          metalness: 0.04,
        });
        clone.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            const m = child as THREE.Mesh;
            m.castShadow = true;
            m.receiveShadow = true;
            if (/body/i.test(m.name)) {
              m.material = kitMat;
            }
          }
        });
        fbGroup.visible = false;
        this.root.add(clone);
        this.boneMap = scanRigBones(clone);
      })
      .catch(() => {
        // Keep clean procedural fallback visible if GLB is unavailable
      });
  }

  setSelectionIndicator(state: 'human' | 'target' | 'none'): void {
    const mat = this.ringMesh.material as THREE.MeshBasicMaterial;
    if (state === 'human') {
      mat.color.setHex(0x22c55e);
      mat.opacity = 0.88;
    } else if (state === 'target') {
      mat.color.setHex(0x38bdf8);
      mat.opacity = 0.48;
    } else {
      mat.opacity = 0;
    }
  }

  updatePose(dt: number, pose: ProceduralPoseInput): void {
    const speedRatio = THREE.MathUtils.clamp(pose.speed / Math.max(0.1, pose.maxSpeed), 0, 1.35);
    const freq = 5.5 + speedRatio * 7.5;
    if (pose.speed > 0.25) {
      this.stridePhase += dt * freq;
    } else {
      this.stridePhase = THREE.MathUtils.lerp(this.stridePhase, Math.round(this.stridePhase / Math.PI) * Math.PI, Math.min(1, dt * 8));
    }

    // Smooth banking on turns & forward pitch lean on sprint
    const targetBank = THREE.MathUtils.clamp(-pose.bankAngle * 0.26 * speedRatio, -0.28, 0.28);
    const targetLean = pose.isSprinting ? 0.24 * speedRatio : 0.08 * speedRatio;
    this.smoothBank = THREE.MathUtils.lerp(this.smoothBank, targetBank, Math.min(1, dt * 10));
    this.smoothLean = THREE.MathUtils.lerp(this.smoothLean, targetLean, Math.min(1, dt * 10));

    // Neck/head angle toward ball (clamped ±0.7 rad)
    const toBallX = pose.ballWorldPos.x - pose.playerWorldPos.x;
    const toBallZ = pose.ballWorldPos.z - pose.playerWorldPos.z;
    const ballWorldYaw = Math.atan2(toBallX, toBallZ);
    let relYaw = ballWorldYaw - pose.facingRad;
    while (relYaw > Math.PI) relYaw -= Math.PI * 2;
    while (relYaw < -Math.PI) relYaw += Math.PI * 2;
    const clampedHeadYaw = THREE.MathUtils.clamp(relYaw, -0.72, 0.72);
    this.smoothHeadYaw = THREE.MathUtils.lerp(this.smoothHeadYaw, clampedHeadYaw, Math.min(1, dt * 9));

    const swing = Math.sin(this.stridePhase) * 0.72 * Math.min(1, speedRatio * 1.15);
    const kneeBendL = Math.max(0, -Math.cos(this.stridePhase)) * 0.85 * Math.min(1, speedRatio);
    const kneeBendR = Math.max(0, Math.cos(this.stridePhase)) * 0.85 * Math.min(1, speedRatio);

    if (this.fallbackLegs) {
      this.fallbackLegs.legL.rotation.x = swing;
      this.fallbackLegs.legR.rotation.x = -swing;
      this.fallbackLegs.torso.rotation.x = this.smoothLean;
      this.fallbackLegs.torso.rotation.z = this.smoothBank;
    }

    const bm = this.boneMap;
    if (!bm) return;
    const blend = Math.min(1, dt * 16);

    // Slide tackle pose overrides stride
    if (pose.tacklePhase > 0) {
      if (bm.pelvis) bm.pelvis.position.y = THREE.MathUtils.lerp(bm.pelvis.position.y, bm.restPelvisY * 0.42, blend);
      blendBoneEuler(bm.spine, bm.restQuats, -0.52, 0, 0.14, blend);
      blendBoneEuler(bm.thighR, bm.restQuats, -1.25, 0, 0, blend);
      blendBoneEuler(bm.calfR, bm.restQuats, 0.08, 0, 0, blend);
      blendBoneEuler(bm.thighL, bm.restQuats, 0.45, 0, 0, blend);
      blendBoneEuler(bm.calfL, bm.restQuats, 1.05, 0, 0, blend);
      blendBoneEuler(bm.upperArmL, bm.restQuats, 0.2, 0, -0.75, blend);
      blendBoneEuler(bm.upperArmR, bm.restQuats, -0.4, 0, 0.6, blend);
      return;
    }

    if (bm.pelvis) {
      const bob = pose.speed > 0.3 ? Math.abs(Math.cos(this.stridePhase)) * 0.045 * speedRatio : 0;
      bm.pelvis.position.y = THREE.MathUtils.lerp(bm.pelvis.position.y, bm.restPelvisY + bob, blend);
    }

    // Banking + Sprint forward lean
    blendBoneEuler(bm.pelvis, bm.restQuats, this.smoothLean * 0.45, 0, this.smoothBank, blend);
    blendBoneEuler(bm.spine, bm.restQuats, this.smoothLean, 0, this.smoothBank * 0.7, blend);
    blendBoneEuler(bm.neck, bm.restQuats, 0.06, this.smoothHeadYaw * 0.45, 0, blend);
    blendBoneEuler(bm.head, bm.restQuats, -0.04, this.smoothHeadYaw * 0.55, 0, blend);

    // Kick leg swing overrides right leg during kickPhase
    const rightThighX = pose.kickPhase > 0 ? -Math.sin(pose.kickPhase * Math.PI) * 1.25 : -swing;
    const rightCalfX = pose.kickPhase > 0 ? Math.max(0, Math.cos(pose.kickPhase * Math.PI)) * 0.9 : kneeBendR;

    blendBoneEuler(bm.thighL, bm.restQuats, swing, 0, 0, blend);
    blendBoneEuler(bm.calfL, bm.restQuats, kneeBendL, 0, 0, blend);
    blendBoneEuler(bm.thighR, bm.restQuats, rightThighX, 0, 0, blend);
    blendBoneEuler(bm.calfR, bm.restQuats, rightCalfX, 0, 0, blend);

    // Counter-swing arms naturally
    blendBoneEuler(bm.upperArmL, bm.restQuats, -swing * 0.75 + 0.15, 0, -0.25, blend);
    blendBoneEuler(bm.upperArmR, bm.restQuats, swing * 0.75 + 0.15, 0, 0.25, blend);
    blendBoneEuler(bm.lowerArmL, bm.restQuats, -0.45, 0, 0, blend);
    blendBoneEuler(bm.lowerArmR, bm.restQuats, -0.45, 0, 0, blend);
  }
}
