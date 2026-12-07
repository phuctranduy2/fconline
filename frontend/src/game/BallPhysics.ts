import * as THREE from 'three';

export interface PitchDimensions {
  length: number; // X axis (-length/2 .. +length/2), standard ~105m
  width: number;  // Z axis (-width/2 .. +width/2), standard ~68m
  goalWidth: number; // ~7.32m
  goalHeight: number; // ~2.44m
}

export const PITCH: PitchDimensions = {
  length: 100,
  width: 64,
  goalWidth: 8.2,
  goalHeight: 2.6,
};

export interface BallStepResult {
  goalScoredBy: 0 | 1 | null;
  outOfBounds: 'throw' | 'corner' | 'goalkick' | null;
  outTeam: 0 | 1 | null;
  postHit: boolean;
}

/**
 * 3D Ball Physics with gravity, grass friction, bounce, goal detection,
 * and Magnus lateral curl spin for Z + D finesse shots.
 */
export class BallPhysics {
  readonly pos = new THREE.Vector3(0, 0.11, 0);
  readonly vel = new THREE.Vector3(0, 0, 0);
  /** Angular velocity (spin.y creates lateral Magnus curve during flight). */
  readonly spin = new THREE.Vector3(0, 0, 0);
  readonly radius = 0.11;

  lastTouchTeam: 0 | 1 | null = null;
  lastTouchPlayerIdx = -1;
  ownerIdx: number | null = null;

  reset(x = 0, z = 0): void {
    this.pos.set(x, this.radius, z);
    this.vel.set(0, 0, 0);
    this.spin.set(0, 0, 0);
    this.ownerIdx = null;
  }

  kick(opts: {
    dirX: number;
    dirZ: number;
    speed: number;
    loftY?: number;
    curlSpinY?: number;
    team: 0 | 1;
    playerIdx: number;
  }): void {
    const len = Math.hypot(opts.dirX, opts.dirZ) || 1;
    const nx = opts.dirX / len;
    const nz = opts.dirZ / len;
    this.vel.set(nx * opts.speed, opts.loftY ?? 0, nz * opts.speed);
    this.spin.set(nz * 6, opts.curlSpinY ?? 0, -nx * 6);
    this.ownerIdx = null;
    this.lastTouchTeam = opts.team;
    this.lastTouchPlayerIdx = opts.playerIdx;
  }

  /** Distance from ball to the closest opponent goal center (used by audio buildup). */
  distanceToNearestGoal(): number {
    const gx = PITCH.length / 2;
    const d0 = Math.hypot(this.pos.x - gx, this.pos.z);
    const d1 = Math.hypot(this.pos.x + gx, this.pos.z);
    return Math.min(d0, d1);
  }

  step(dt: number): BallStepResult {
    const res: BallStepResult = { goalScoredBy: null, outOfBounds: null, outTeam: null, postHit: false };

    if (this.ownerIdx !== null) {
      // Ball stays grounded on grass while dribbled
      this.pos.y = this.radius;
      this.vel.y = 0;
      this.spin.multiplyScalar(0.85);
      return res;
    }

    const gravity = 14.5;
    const magnusFactor = 0.052; // Creates visible banana curve on Z + D shots

    // Magnus acceleration perpendicular to horizontal velocity (up x vel = (-vel.z, 0, vel.x))
    if (Math.abs(this.spin.y) > 0.05) {
      const speedXZ = Math.hypot(this.vel.x, this.vel.z);
      if (speedXZ > 1.5) {
        const ax = -this.vel.z * this.spin.y * magnusFactor;
        const az = this.vel.x * this.spin.y * magnusFactor;
        this.vel.x += ax * dt;
        this.vel.z += az * dt;
      }
    }

    // Air drag & gravity
    const inAir = this.pos.y > this.radius + 0.01 || this.vel.y > 0.05;
    if (inAir) {
      this.vel.y -= gravity * dt;
      this.vel.x *= Math.exp(-0.22 * dt);
      this.vel.z *= Math.exp(-0.22 * dt);
    } else {
      this.vel.x *= Math.exp(-1.55 * dt);
      this.vel.z *= Math.exp(-1.55 * dt);
    }

    this.spin.y *= Math.exp(-0.45 * dt);

    this.pos.x += this.vel.x * dt;
    this.pos.y += this.vel.y * dt;
    this.pos.z += this.vel.z * dt;

    // Ground bounce
    if (this.pos.y < this.radius) {
      this.pos.y = this.radius;
      if (this.vel.y < -0.9) {
        this.vel.y = -this.vel.y * 0.56;
      } else {
        this.vel.y = 0;
      }
    }

    // Check goals & goalposts at +/- length/2
    const halfL = PITCH.length / 2;
    const halfW = PITCH.width / 2;
    const halfGoal = PITCH.goalWidth / 2;

    if (Math.abs(this.pos.x) >= halfL - this.radius) {
      const inGoalMouthZ = Math.abs(this.pos.z) < halfGoal - this.radius;
      const underCrossbar = this.pos.y <= PITCH.goalHeight - this.radius;

      // Post collision
      for (const pz of [-halfGoal, halfGoal]) {
        const dx = this.pos.x - Math.sign(this.pos.x) * halfL;
        const dz = this.pos.z - pz;
        const dist = Math.hypot(dx, dz);
        if (dist < this.radius + 0.08 && this.pos.y <= PITCH.goalHeight + 0.1) {
          this.vel.x *= -0.7;
          this.vel.z += Math.sign(dz || 1) * 3.5;
          res.postHit = true;
          return res;
        }
      }

      if (Math.abs(this.pos.x) > halfL + this.radius) {
        if (inGoalMouthZ && underCrossbar) {
          // Team 0 attacks +X (scores on +halfL), Team 1 attacks -X (scores on -halfL)
          res.goalScoredBy = this.pos.x > 0 ? 0 : 1;
          return res;
        }
        const defendingTeam: 0 | 1 = this.pos.x > 0 ? 1 : 0;
        if (this.lastTouchTeam === defendingTeam) {
          res.outOfBounds = 'corner';
          res.outTeam = defendingTeam === 1 ? 0 : 1;
        } else {
          res.outOfBounds = 'goalkick';
          res.outTeam = defendingTeam;
        }
        return res;
      }
    }

    // Sideline throw-in check
    if (Math.abs(this.pos.z) > halfW + this.radius) {
      res.outOfBounds = 'throw';
      res.outTeam = this.lastTouchTeam === 0 ? 1 : 0;
    }

    return res;
  }
}
