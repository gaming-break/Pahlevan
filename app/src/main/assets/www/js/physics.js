// ============================================================================
// FIXED-TIMESTEP 2D SOFT-BODY & RAGDOLL PHYSICS SYSTEM
// Tailored for hilarious hyper-casual launch & bounce feel at 60fps.
// ============================================================================
import { AB_CONFIG } from './config.js';

export const WORLD_GROUND_Y = 0; // Ground level in world units (y < 0 is up in air!)
export const PIXELS_PER_METER = 28;

export class PhysicsSystem {
  constructor() {
    this.reset(1, 1, 2, 1, 75, 3.4, {});
  }

  reset(launchMult, bounceMult, maxBoosts, boostMult, magnetRadius, comboDuration, skinPerk = {}) {
    this.launchMult = launchMult * (skinPerk.launchMult || 1);
    this.bounceMult = bounceMult * (skinPerk.bounceMult || 1);
    this.boostMult = boostMult * (skinPerk.boostMult || 1);
    this.maxBoosts = maxBoosts + (skinPerk.extraBoost || 0);
    this.boostsLeft = this.maxBoosts;
    this.magnetRadius = magnetRadius;
    this.comboDuration = comboDuration * (skinPerk.comboMult || 1);
    this.skinPerk = skinPerk;

    // Pahlevan body state (world coordinates: +x right, -y up, ground at y = 0)
    this.player = {
      x: 0,
      y: -76, // perched on catapult cup
      vx: 0,
      vy: 0,
      radius: 28,
      angle: 0,
      angVel: 0,
      squashX: 1,
      squashY: 1,
      squashVel: 0,
      eyeBulge: 0,
      mustacheWhip: 0,
      limbPhase: 0,
      expression: 'happy', // 'happy' | 'whee' | 'bulge' | 'dizzy'
      cannonLockTimer: 0,
      cannonRef: null,
      wingFlash: 0,
    };

    // Slingshot aim state
    this.aim = {
      dragging: false,
      pullX: -55,
      pullY: 32,
      maxPull: 115,
    };

    // Camera & juicy time effects
    this.camera = {
      x: -110,
      y: -170,
      zoom: 1,
      targetZoom: 1,
      shake: 0,
    };

    this.timeScale = 1;
    this.slowMoTimer = 0;
    this.hitStopTimer = 0;

    // Run metrics
    this.phase = 'aim'; // 'aim' | 'fly' | 'flop' | 'ended'
    this.combo = 0;
    this.comboTimer = 0;
    this.maxCombo = 0;
    this.lastTapTs = 0;
    this.distanceMeters = 0;
    this.daricsEarned = 0;
    this.gemsEarned = 0;
    this.bounces = 0;
    this.boostsUsed = 0;
    this.perfects = 0;
    this.camelsHit = 0;
    this.cannonsHit = 0;
    this.revivedOnce = false;
    this.carpetSaveUsed = false;
    this.groundSlideTimer = 0;
  }

  getLaunchVelocity() {
    const power = AB_CONFIG.BASE_LAUNCH_POWER * this.launchMult;
    const dx = -this.aim.pullX;
    const dy = -this.aim.pullY;
    const mag = Math.hypot(dx, dy) || 1;
    const norm = Math.min(1, mag / this.aim.maxPull);
    // Clamp upward launch angle so player always gets a fun arc
    const vx = (dx / mag) * power * (0.45 + 0.65 * norm);
    const vy = Math.min(-380, (dy / mag) * power * (0.45 + 0.65 * norm));
    return { vx, vy };
  }

  getTrajectoryPreview(steps = 16) {
    const { vx, vy } = this.getLaunchVelocity();
    const pts = [];
    let px = this.player.x;
    let py = this.player.y;
    let pvx = vx;
    let pvy = vy;
    const stepDt = 0.045;
    for (let i = 0; i < steps; i++) {
      pvx *= 1 - AB_CONFIG.AIR_DRAG * stepDt;
      pvy += AB_CONFIG.GRAVITY * stepDt;
      px += pvx * stepDt;
      py += pvy * stepDt;
      if (py > -10) break;
      pts.push({ x: px, y: py });
    }
    return pts;
  }

  launch() {
    const { vx, vy } = this.getLaunchVelocity();
    this.player.vx = vx;
    this.player.vy = vy;
    this.player.angVel = 5.5;
    this.player.squashX = 1.38;
    this.player.squashY = 0.68;
    this.player.expression = 'whee';
    this.phase = 'fly';
  }

  triggerSimorghBoost() {
    if (this.phase !== 'fly' && this.phase !== 'flop') return false;
    if (this.boostsLeft <= 0 || this.player.cannonLockTimer > 0) return false;
    this.boostsLeft--;
    this.boostsUsed++;
    this.phase = 'fly';
    this.player.vy = Math.min(this.player.vy * 0.2, 0) + AB_CONFIG.SIMORGH_BOOST_VY * this.boostMult;
    this.player.vx = Math.max(this.player.vx, 280) + AB_CONFIG.SIMORGH_BOOST_VX * this.boostMult;
    this.player.squashX = 0.72;
    this.player.squashY = 1.38;
    this.player.wingFlash = 0.55;
    this.player.angVel = 6.5;
    this.player.expression = 'whee';
    this.lastTapTs = performance.now();
    this.camera.shake = Math.max(this.camera.shake, 7);
    return true;
  }

  reviveInAir() {
    this.revivedOnce = true;
    this.phase = 'fly';
    this.boostsLeft = Math.max(1, this.boostsLeft + 1);
    this.player.y = -240;
    this.player.vy = -780;
    this.player.vx = Math.max(680, this.player.vx + 520);
    this.player.squashX = 0.74;
    this.player.squashY = 1.35;
    this.player.wingFlash = 0.8;
    this.groundSlideTimer = 0;
    this.camera.shake = 12;
  }

  step(dt, obstacles, pickups, events) {
    if (this.hitStopTimer > 0) {
      this.hitStopTimer -= dt;
      return;
    }

    if (this.slowMoTimer > 0) {
      this.slowMoTimer -= dt;
      this.timeScale = 0.42;
    } else {
      this.timeScale += (1 - this.timeScale) * 0.18;
    }

    const simDt = dt * this.timeScale;
    const p = this.player;

    // Squash & stretch spring restoration
    const springForce = (1 - p.squashX) * 140;
    p.squashVel += springForce * simDt;
    p.squashVel *= Math.pow(0.06, simDt);
    p.squashX = Math.max(0.55, Math.min(1.55, p.squashX + p.squashVel * simDt));
    p.squashY = 1 / Math.max(0.62, Math.min(1.55, p.squashX));

    if (p.eyeBulge > 0) p.eyeBulge = Math.max(0, p.eyeBulge - dt);
    if (p.wingFlash > 0) p.wingFlash = Math.max(0, p.wingFlash - dt);
    p.mustacheWhip += simDt * (8 + Math.min(18, Math.hypot(p.vx, p.vy) * 0.02));
    p.limbPhase += simDt * (6 + Math.abs(p.angVel) * 1.4);

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    if (this.phase === 'aim') {
      p.x = this.aim.pullX * 0.55;
      p.y = -76 + this.aim.pullY * 0.45;
      p.angle = this.aim.pullY * 0.004;
      this.camera.x += (-120 - this.camera.x) * 0.12;
      this.camera.y += (-180 - this.camera.y) * 0.12;
      return;
    }

    // Inside Pomegranate Cannon
    if (p.cannonLockTimer > 0) {
      p.cannonLockTimer -= dt;
      if (p.cannonRef) {
        p.x = p.cannonRef.x;
        p.y = p.cannonRef.y - 18;
      }
      if (p.cannonLockTimer <= 0) {
        const mult = this.skinPerk.cannonMult || 1;
        p.vx = 1220 * mult;
        p.vy = -860 * mult;
        p.angVel = 14;
        p.squashX = 1.48;
        p.squashY = 0.64;
        p.eyeBulge = 0.7;
        this.camera.shake = 16;
        this.slowMoTimer = 0.18;
        events.onCannonFire?.(p.x, p.y);
      }
      this._updateCamera(dt);
      return;
    }

    // Air integration
    p.vx *= 1 - AB_CONFIG.AIR_DRAG * simDt;
    p.vy += AB_CONFIG.GRAVITY * simDt;
    p.x += p.vx * simDt;
    p.y += p.vy * simDt;
    p.angle += p.angVel * simDt;

    this.distanceMeters = Math.max(this.distanceMeters, Math.floor(Math.max(0, p.x) / PIXELS_PER_METER));

    // Check pickups (Darics & Gems)
    for (let i = 0; i < pickups.length; i++) {
      const pk = pickups[i];
      if (!pk.active) continue;
      const dx = p.x - pk.x;
      const dy = p.y - pk.y;
      const dist = Math.hypot(dx, dy);
      if (dist < this.magnetRadius) {
        const pull = 780 * simDt / Math.max(18, dist);
        pk.x += dx * pull;
        pk.y += dy * pull;
      }
      if (dist < p.radius + pk.r) {
        pk.active = false;
        events.onPickup?.(pk);
      }
    }

    // Check obstacles
    for (let i = 0; i < obstacles.length; i++) {
      const ob = obstacles[i];
      if (!ob.active || ob.cooldown > 0) continue;

      if (ob.type === 'fan') {
        // Vertical updraft zone
        if (Math.abs(p.x - ob.x) < ob.w * 0.65 && p.y < 0 && p.y > -ob.updraftHeight) {
          p.vy -= 2350 * simDt;
          p.vx = Math.max(p.vx, 340);
          p.expression = 'whee';
          if (Math.random() < 0.25) events.onFanLift?.(p.x, p.y);
        }
        continue;
      }

      const dx = p.x - ob.x;
      const dy = p.y - ob.y;
      const hitDist = p.radius + ob.r;
      if (dx * dx + dy * dy <= hitDist * hitDist) {
        ob.cooldown = 0.45;
        ob.hitAnim = 1;
        this._handleObstacleHit(ob, events);
      }
    }

    // Update obstacle cooldowns
    for (let i = 0; i < obstacles.length; i++) {
      if (obstacles[i].cooldown > 0) obstacles[i].cooldown -= dt;
      if (obstacles[i].hitAnim > 0) obstacles[i].hitAnim = Math.max(0, obstacles[i].hitAnim - dt * 3.2);
    }

    // Ground collision & comedic flop/slide
    if (p.y + p.radius >= WORLD_GROUND_Y) {
      p.y = WORLD_GROUND_Y - p.radius;

      // Occasional lucky rolling magic carpet save on first low flop!
      if (!this.carpetSaveUsed && p.vx > 240 && Math.random() < 0.22) {
        this.carpetSaveUsed = true;
        p.vy = -780 * this.bounceMult;
        p.vx += 240;
        p.squashX = 1.45;
        p.squashY = 0.65;
        events.onRollingCarpetSave?.(p.x, WORLD_GROUND_Y);
      } else if (Math.abs(p.vy) > 190) {
        // Ground bounce
        p.vy = -Math.abs(p.vy) * (0.48 * this.bounceMult);
        p.vx *= 0.84;
        p.angVel = p.vx * 0.015;
        p.squashX = 1.42;
        p.squashY = 0.65;
        p.eyeBulge = 0.35;
        p.expression = 'bulge';
        this.phase = 'flop';
        this.camera.shake = Math.min(10, Math.abs(p.vy) * 0.015);
        events.onGroundBounce?.(p.x, WORLD_GROUND_Y);
      } else {
        // Belly slide along Persian sand/grass
        p.vy = 0;
        p.vx *= Math.pow(0.18, simDt);
        p.angVel *= 0.8;
        p.angle += (Math.PI * 0.45 - p.angle) * 0.14;
        p.expression = 'dizzy';
        this.phase = 'flop';
        this.groundSlideTimer += dt;
        if (Math.random() < 0.35 && p.vx > 60) {
          events.onSlideDust?.(p.x, WORLD_GROUND_Y);
        }
        if (Math.abs(p.vx) < AB_CONFIG.STOP_SPEED_THRESHOLD && this.groundSlideTimer > 0.35) {
          p.vx = 0;
          this.phase = 'ended';
          events.onRunEnd?.();
        }
      }
    }

    this._updateCamera(dt);
  }

  _handleObstacleHit(ob, events) {
    const p = this.player;
    this.bounces++;
    this.combo++;
    this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.comboTimer = this.comboDuration;

    const perfectWindow = AB_CONFIG.PERFECT_BOUNCE_WINDOW_MS + (this.skinPerk.perfectBonusMs || 0);
    const isPerfect = (performance.now() - this.lastTapTs) <= perfectWindow;
    if (isPerfect) this.perfects++;

    const isRandomBoing = Math.random() < AB_CONFIG.RANDOM_BOING_CHANCE;
    const perfectMult = isPerfect ? AB_CONFIG.PERFECT_BOUNCE_MULTIPLIER : 1;
    const boingMult = isRandomBoing ? AB_CONFIG.RANDOM_BOING_MULTIPLIER : 1;
    const totalMult = this.bounceMult * perfectMult * boingMult;

    p.eyeBulge = 0.45;
    p.expression = 'bulge';
    p.squashX = 1.46;
    p.squashY = 0.64;

    if (ob.type === 'carpet') {
      p.vy = -880 * totalMult;
      p.vx = Math.max(p.vx + 160, 520);
      p.angVel = 7;
      this.camera.shake = 9;
      if (isRandomBoing) this.slowMoTimer = 0.15;
    } else if (ob.type === 'lamassu') {
      p.vy = -740 * totalMult;
      p.vx = Math.max(p.vx + 220, 560);
      p.angVel = -8;
      this.camera.shake = 8;
    } else if (ob.type === 'camel') {
      this.camelsHit++;
      const cMult = (this.skinPerk.camelMult || 1) * totalMult;
      p.vy = -660 * cMult;
      p.vx = Math.max(p.vx + 460 * cMult, 780);
      p.angVel = 10;
      this.camera.shake = 13;
      this.hitStopTimer = 0.04;
    } else if (ob.type === 'cannon') {
      this.cannonsHit++;
      p.cannonLockTimer = 0.24;
      p.cannonRef = ob;
      p.vx = 0;
      p.vy = 0;
      ob.consumed = true;
      events.onObstacleHit?.(ob, isPerfect, isRandomBoing);
      return;
    } else if (ob.type === 'column') {
      ob.wobble = 1;
      p.vy = -640 * totalMult;
      p.vx = Math.max(p.vx + 140, 480);
      p.angVel = 6;
      this.camera.shake = 7;
    } else if (ob.type === 'div') {
      const dMult = (this.skinPerk.divMult || 1) * totalMult;
      p.vy = -930 * dMult;
      p.vx = Math.max(p.vx + 190, 540);
      p.angVel = -6;
      this.camera.shake = 10;
    }

    events.onObstacleHit?.(ob, isPerfect, isRandomBoing);
  }

  _updateCamera(dt) {
    const p = this.player;
    const speed = Math.hypot(p.vx, p.vy);
    const lookAhead = Math.min(180, p.vx * 0.22);
    const targetX = p.x + lookAhead - 120;
    const targetY = Math.min(-150, p.y * 0.72 - 140);
    this.camera.x += (targetX - this.camera.x) * Math.min(1, dt * 7);
    this.camera.y += (targetY - this.camera.y) * Math.min(1, dt * 6);

    // Zoom out smoothly when flying high & fast
    const heightFactor = Math.min(0.28, Math.max(0, (-p.y - 220) / 1400));
    const speedFactor = Math.min(0.12, speed / 5500);
    this.camera.targetZoom = Math.max(0.64, 1 - heightFactor - speedFactor);
    this.camera.zoom += (this.camera.targetZoom - this.camera.zoom) * Math.min(1, dt * 3.5);
    this.camera.shake = Math.max(0, this.camera.shake - dt * 28);
  }
}
