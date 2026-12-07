import * as THREE from 'three';

export interface PlayerInputState {
  moveX: number; // -1..1
  moveZ: number; // -1..1
  sprint: boolean; // E or Shift
  passPressed: boolean; // S
  shootDown: boolean; // D
  shootReleased: boolean;
  shootHeldTime: number;
  shootPower: number; // 0..1
  finesseHeld: boolean; // Z + D (curled shot)
  tacklePressed: boolean; // D when off ball
  switchPressed: boolean; // Tab / Q
}

/**
 * Pure PC FC Online Input Controller:
 * - Arrow keys / WASD: Move
 * - E / Shift: Sprint (drains Stamina)
 * - S: Ground pass
 * - D: Hold to charge Shot (with power bar) on ball; press to Tackle off ball
 * - Z + D: Finesse Curled Shot (adds Magnus lateral spin to BallPhysics)
 * - Tab / Q: Switch active player
 */
export class PlayerController {
  private keys = new Set<string>();
  private passQueued = false;
  private switchQueued = false;
  private tackleQueued = false;
  private shootDown = false;
  private shootReleased = false;
  private shootHoldStart = 0;
  private lastShootPower = 0;

  stamina = 100;
  activeHasBall = false;

  constructor() {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code)) {
      e.preventDefault();
    }

    if (!e.repeat) {
      if (e.code === 'KeyS' || (e.code === 'KeyW' && this.activeHasBall)) this.passQueued = true;
      if (e.code === 'KeyA') {
        if (this.activeHasBall) this.passQueued = true;
        else this.tackleQueued = true;
      }
      if (e.code === 'Tab' || e.code === 'KeyQ') this.switchQueued = true;
      if (e.code === 'KeyD') {
        if (this.activeHasBall) {
          this.shootDown = true;
          this.shootHoldStart = performance.now();
        } else {
          this.tackleQueued = true;
        }
      }
    }
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.code === 'KeyD' && this.shootDown) {
      const heldSec = (performance.now() - this.shootHoldStart) / 1000;
      this.lastShootPower = THREE.MathUtils.clamp(0.28 + heldSec / 0.85, 0.28, 1.0);
      this.shootDown = false;
      this.shootReleased = true;
    }
  };

  private onBlur = (): void => {
    this.keys.clear();
    this.shootDown = false;
  };

  peekHud(): { shootDown: boolean; shootPower: number; finesseHeld: boolean; stamina: number } {
    const heldTime = this.shootDown ? (performance.now() - this.shootHoldStart) / 1000 : 0;
    const shootPower = this.shootDown
      ? THREE.MathUtils.clamp(heldTime / 0.85, 0.08, 1.0)
      : this.lastShootPower;
    return {
      shootDown: this.shootDown,
      shootPower,
      finesseHeld: this.keys.has('KeyZ'),
      stamina: this.stamina,
    };
  }

  sample(dt: number, activeHasBall: boolean): PlayerInputState {
    this.activeHasBall = activeHasBall;

    let mx = 0;
    let mz = 0;
    // Broadcast view: +X is attacking right, -Z is up (away from broadcast camera)
    if (this.keys.has('ArrowRight')) mx += 1;
    if (this.keys.has('ArrowLeft')) mx -= 1;
    if (this.keys.has('ArrowUp')) mz -= 1;
    if (this.keys.has('ArrowDown')) mz += 1;

    // Also allow WASD when not conflicting with FC Online action keys, OR Arrow keys primarily;
    // Note: S = Pass, D = Shoot/Tackle -> so W / A can steer or arrows handle 8-way cleanly.
    // Supporting arrows + W (up) / A (left) while keeping S/D dedicated to Pass/Shoot!
    if (this.keys.has('KeyW')) mz -= 1;
    if (this.keys.has('KeyA')) mx -= 1;

    const len = Math.hypot(mx, mz);
    if (len > 1) {
      mx /= len;
      mz /= len;
    }

    const wantsSprint = this.keys.has('KeyE') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const moving = len > 0.1;
    const sprint = wantsSprint && moving && this.stamina > 4;

    if (sprint) {
      this.stamina = Math.max(0, this.stamina - 24 * dt);
    } else {
      this.stamina = Math.min(100, this.stamina + (moving ? 9 : 18) * dt);
    }

    const heldTime = this.shootDown ? (performance.now() - this.shootHoldStart) / 1000 : 0;
    const livePower = this.shootDown
      ? THREE.MathUtils.clamp(heldTime / 0.85, 0.08, 1.0)
      : this.shootReleased
        ? this.lastShootPower
        : 0;

    const state: PlayerInputState = {
      moveX: mx,
      moveZ: mz,
      sprint,
      passPressed: this.passQueued,
      shootDown: this.shootDown,
      shootReleased: this.shootReleased,
      shootHeldTime: heldTime,
      shootPower: livePower,
      finesseHeld: this.keys.has('KeyZ'),
      tacklePressed: this.tackleQueued,
      switchPressed: this.switchQueued,
    };

    this.passQueued = false;
    this.shootReleased = false;
    this.tackleQueued = false;
    this.switchQueued = false;
    return state;
  }
}
