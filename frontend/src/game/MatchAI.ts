import * as THREE from 'three';
import { BallPhysics, PITCH } from './BallPhysics';
import { ProceduralFootballerRig } from './ProceduralBones';

export interface SimPlayer {
  index: number; // 0..10 Home (team 0), 11..21 Away (team 1)
  id: number;
  name: string;
  slot: string;
  team: 0 | 1;
  isKeeper: boolean;
  ovr: number;
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  audio_url: string | null;
  glb_url: string;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  homeAnchor: THREE.Vector3;
  facingRad: number;
  prevFacingRad: number;
  kickTimer: number;
  tackleTimer: number;
  stunTimer: number;
  rig: ProceduralFootballerRig;
}

export interface MatchEventsHandler {
  onPass: (player: SimPlayer) => void;
  onShot: (player: SimPlayer, finesse: boolean) => void;
}

const SLOT_COORDS_HOME: Array<[string, number, number]> = [
  ['GK', -46, 0],
  ['LB', -31, -21],
  ['CB1', -34, -8],
  ['CB2', -34, 8],
  ['RB', -31, 21],
  ['CDM', -18, 0],
  ['CM1', -9, -14],
  ['CM2', -9, 14],
  ['LW', 10, -21],
  ['ST', 14, 0],
  ['RW', 10, 21],
];

export function initialSlotPos(slotIndex: number, team: 0 | 1): THREE.Vector3 {
  const [, x, z] = SLOT_COORDS_HOME[slotIndex] ?? ['CM', -10, 0];
  return team === 0 ? new THREE.Vector3(x, 0, z) : new THREE.Vector3(-x, 0, -z);
}

/**
 * 11v11 AI Coordinator for teammates and opponents:
 * - Dynamic tactical shifting along X with ball position
 * - Closest defender presses the ball carrier / steals
 * - Ball holder looks for open forward pass or takes shot near box
 * - Goalkeeper guards goal line & sweeps loose balls in box
 */
export class MatchAI {
  private aiDecisionCooldown = 0;

  findBestPassTarget(players: SimPlayer[], passer: SimPlayer, dirX: number, dirZ: number): SimPlayer | null {
    const aimLen = Math.hypot(dirX, dirZ) || 1;
    const ax = dirX / aimLen;
    const az = dirZ / aimLen;

    let best: SimPlayer | null = null;
    let bestScore = -Infinity;

    for (const mate of players) {
      if (mate.team !== passer.team || mate.index === passer.index) continue;
      const dx = mate.pos.x - passer.pos.x;
      const dz = mate.pos.z - passer.pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 2.2 || dist > 48) continue;

      const dot = (dx / dist) * ax + (dz / dist) * az;
      if (dot < 0.05) continue;

      const score = dot * 3.0 - Math.abs(dist - 16) * 0.05 + (mate.isKeeper ? -1.5 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = mate;
      }
    }
    return best;
  }

  step(
    dt: number,
    players: SimPlayer[],
    ball: BallPhysics,
    humanIndex: number,
    events: MatchEventsHandler,
  ): void {
    this.aiDecisionCooldown = Math.max(0, this.aiDecisionCooldown - dt);

    // Pick 1 closest AI presser for team 1 (and 1 for team 0 when team 0 doesn't have human near)
    const chasers: Record<0 | 1, number> = { 0: -1, 1: -1 };
    for (const team of [0, 1] as const) {
      let minD = Infinity;
      for (const p of players) {
        if (p.team !== team || p.isKeeper || p.index === humanIndex) continue;
        const d = p.pos.distanceTo(ball.pos);
        if (d < minD) {
          minD = d;
          chasers[team] = p.index;
        }
      }
    }

    const ballShiftX = THREE.MathUtils.clamp(ball.pos.x * 0.42, -16, 16);

    for (const p of players) {
      if (p.stunTimer > 0) p.stunTimer = Math.max(0, p.stunTimer - dt);
      if (p.kickTimer > 0) p.kickTimer = Math.max(0, p.kickTimer - dt);
      if (p.tackleTimer > 0) p.tackleTimer = Math.max(0, p.tackleTimer - dt);

      if (p.index === humanIndex) continue; // Controlled directly by PlayerController

      const attackDir = p.team === 0 ? 1 : -1;
      const ownsBall = ball.ownerIdx === p.index;

      // Goalkeeper positioning & saving
      if (p.isKeeper) {
        const goalX = p.team === 0 ? -PITCH.length / 2 + 2.1 : PITCH.length / 2 - 2.1;
        const targetZ = THREE.MathUtils.clamp(ball.pos.z * 0.45, -PITCH.goalWidth / 2 + 0.6, PITCH.goalWidth / 2 - 0.6);
        this.steerPlayer(p, goalX, targetZ, 6.2, dt);

        if (ownsBall && this.aiDecisionCooldown <= 0) {
          const mate = this.findBestPassTarget(players, p, attackDir, 0) ?? players.find((q) => q.team === p.team && !q.isKeeper);
          if (mate) {
            ball.kick({
              dirX: mate.pos.x - p.pos.x,
              dirZ: mate.pos.z - p.pos.z,
              speed: 19,
              loftY: 3.6,
              team: p.team,
              playerIdx: p.index,
            });
            p.kickTimer = 0.28;
            this.aiDecisionCooldown = 0.55;
            events.onPass(p);
          }
        }
        continue;
      }

      // If AI player holds the ball: dribble towards goal, pass, or shoot!
      if (ownsBall) {
        const oppGoalX = attackDir * (PITCH.length / 2);
        const distToGoal = Math.hypot(oppGoalX - p.pos.x, p.pos.z);

        if (distToGoal < 24 && this.aiDecisionCooldown <= 0) {
          const aimZ = (Math.random() - 0.5) * (PITCH.goalWidth - 1.4);
          ball.kick({
            dirX: oppGoalX - p.pos.x,
            dirZ: aimZ - p.pos.z,
            speed: 25 + (p.sho / 99) * 6,
            loftY: 2.3 + Math.random() * 1.4,
            curlSpinY: (Math.random() - 0.5) * 3,
            team: p.team,
            playerIdx: p.index,
          });
          p.kickTimer = 0.3;
          this.aiDecisionCooldown = 0.65;
          events.onShot(p, false);
          continue;
        }

        // Check nearest opponent pressure
        let pressured = false;
        for (const opp of players) {
          if (opp.team !== p.team && opp.pos.distanceTo(p.pos) < 5.5) {
            pressured = true;
            break;
          }
        }

        if (pressured && this.aiDecisionCooldown <= 0) {
          const target = this.findBestPassTarget(players, p, attackDir, (Math.random() - 0.5) * 0.6);
          if (target) {
            const dist = target.pos.distanceTo(p.pos);
            ball.kick({
              dirX: target.pos.x - p.pos.x,
              dirZ: target.pos.z - p.pos.z,
              speed: THREE.MathUtils.clamp(dist * 0.95 + 7, 13, 24),
              loftY: 0,
              team: p.team,
              playerIdx: p.index,
            });
            p.kickTimer = 0.28;
            this.aiDecisionCooldown = 0.55;
            events.onPass(p);
            continue;
          }
        }

        const speed = 5.4 + (p.pac / 99) * 1.6;
        this.steerPlayer(p, oppGoalX, p.homeAnchor.z * 0.45, speed, dt);
        continue;
      }

      // Off-ball AI behavior: press ball if designated chaser, else hold tactical formation + run into space
      const isChaser = chasers[p.team] === p.index && (ball.ownerIdx === null || players[ball.ownerIdx].team !== p.team);
      if (isChaser) {
        const chaseSpeed = 5.9 + (p.pac / 99) * 1.8;
        this.steerPlayer(p, ball.pos.x, ball.pos.z, chaseSpeed, dt);
      } else {
        const teamHasBall = ball.ownerIdx !== null && players[ball.ownerIdx].team === p.team;
        const pushBonus = teamHasBall ? attackDir * 10 : -attackDir * 7;
        const tx = THREE.MathUtils.clamp(p.homeAnchor.x + ballShiftX * 0.65 + pushBonus, -PITCH.length / 2 + 4, PITCH.length / 2 - 4);
        const tz = THREE.MathUtils.clamp(p.homeAnchor.z + (ball.pos.z - p.homeAnchor.z) * 0.22, -PITCH.width / 2 + 2, PITCH.width / 2 - 2);
        this.steerPlayer(p, tx, tz, 5.2, dt);
      }
    }
  }

  private steerPlayer(p: SimPlayer, targetX: number, targetZ: number, maxSpeed: number, dt: number): void {
    const dx = targetX - p.pos.x;
    const dz = targetZ - p.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.35) {
      p.vel.multiplyScalar(Math.exp(-8 * dt));
      return;
    }
    const desiredVx = (dx / dist) * Math.min(maxSpeed, dist * 3.5);
    const desiredVz = (dz / dist) * Math.min(maxSpeed, dist * 3.5);
    p.vel.x = THREE.MathUtils.lerp(p.vel.x, desiredVx, Math.min(1, dt * 7.5));
    p.vel.z = THREE.MathUtils.lerp(p.vel.z, desiredVz, Math.min(1, dt * 7.5));
  }
}
