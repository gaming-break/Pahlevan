// ============================================================================
// PROCEDURAL SPAWNER SYSTEM WITH OBJECT POOLING & FAIR PROGRESSIVE DIFFICULTY
// ============================================================================
import { WORLDS } from './config.js';
import { PIXELS_PER_METER } from './physics.js';

export class SpawnerSystem {
  constructor() {
    this.obstacles = [];
    this.pickups = [];
    this.nextSpawnX = 320;
    this.nextCoinX = 240;
  }

  reset() {
    for (const o of this.obstacles) o.active = false;
    for (const p of this.pickups) p.active = false;
    this.nextSpawnX = 300;
    this.nextCoinX = 220;
  }

  getWorldForDist(meters) {
    let current = WORLDS[0];
    for (const w of WORLDS) {
      if (meters >= w.minDist) current = w;
    }
    return current;
  }

  update(cameraRightX, playerDistMeters) {
    // Recycle behind camera
    const cullX = cameraRightX - 1400;
    for (const o of this.obstacles) {
      if (o.active && o.x < cullX) o.active = false;
    }
    for (const p of this.pickups) {
      if (p.active && p.x < cullX) p.active = false;
    }

    // Progressive spacing: friendly dense bounces early, wider strategic gaps later
    const diff = Math.min(1, playerDistMeters / 2400);
    while (this.nextSpawnX < cameraRightX + 950) {
      this._spawnObstacle(this.nextSpawnX, diff, playerDistMeters);
      const minGap = 210 + diff * 135;
      const maxGap = 310 + diff * 180;
      this.nextSpawnX += minGap + Math.random() * (maxGap - minGap);
    }

    while (this.nextCoinX < cameraRightX + 950) {
      this._spawnCoinArc(this.nextCoinX);
      this.nextCoinX += 330 + Math.random() * 200;
    }
  }

  _allocObstacle() {
    for (const o of this.obstacles) {
      if (!o.active) return o;
    }
    const obj = { active: false };
    this.obstacles.push(obj);
    return obj;
  }

  _allocPickup() {
    for (const p of this.pickups) {
      if (!p.active) return p;
    }
    const obj = { active: false };
    this.pickups.push(obj);
    return obj;
  }

  _spawnObstacle(x, diff, distMeters) {
    // Weighted pool based on progression
    const pool = ['carpet', 'carpet', 'lamassu', 'column'];
    if (distMeters > 40) pool.push('camel', 'fan');
    if (distMeters > 120) pool.push('cannon', 'div');
    if (distMeters > 350) pool.push('div', 'cannon', 'camel');

    const type = pool[Math.floor(Math.random() * pool.length)];
    const ob = this._allocObstacle();
    ob.active = true;
    ob.type = type;
    ob.x = x;
    ob.cooldown = 0;
    ob.hitAnim = 0;
    ob.wobble = 0;
    ob.consumed = false;
    ob.phase = Math.random() * Math.PI * 2;

    if (type === 'carpet') {
      ob.y = -45 - Math.random() * 140;
      ob.r = 44;
      ob.w = 96;
    } else if (type === 'lamassu') {
      ob.y = -46;
      ob.r = 46;
      ob.w = 88;
    } else if (type === 'camel') {
      ob.y = -44;
      ob.r = 44;
      ob.w = 88;
    } else if (type === 'cannon') {
      ob.y = -38 - Math.random() * 65;
      ob.r = 42;
      ob.w = 80;
    } else if (type === 'fan') {
      ob.y = -28;
      ob.r = 38;
      ob.w = 86;
      ob.updraftHeight = 420;
    } else if (type === 'column') {
      ob.y = -68;
      ob.r = 42;
      ob.w = 52;
    } else if (type === 'div') {
      ob.y = -170 - Math.random() * 170;
      ob.r = 48;
      ob.w = 92;
    }
  }

  _spawnCoinArc(startX) {
    const count = 4 + Math.floor(Math.random() * 4);
    const arcBaseY = -85 - Math.random() * 190;
    const arcHeight = 55 + Math.random() * 60;
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const pk = this._allocPickup();
      pk.active = true;
      pk.kind = (i === Math.floor(count / 2) && Math.random() < 0.14) ? 'gem' : 'daric';
      pk.x = startX + i * 44;
      pk.y = arcBaseY - Math.sin(t * Math.PI) * arcHeight;
      pk.r = pk.kind === 'gem' ? 18 : 16;
      pk.bob = i * 0.6;
    }
  }

  spawnBurstCoins(cx, cy, count = 3) {
    for (let i = 0; i < count; i++) {
      const pk = this._allocPickup();
      pk.active = true;
      pk.kind = 'daric';
      pk.x = cx + (i - 1) * 34;
      pk.y = cy - 30 - Math.abs(i - 1) * 18;
      pk.r = 16;
      pk.bob = i;
    }
  }
}
