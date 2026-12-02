// ============================================================================
// 2.5D FLAT-VECTOR ANCIENT PERSIAN RENDERER (60fps Procedural Canvas)
// ============================================================================
import { SKINS } from './config.js';
import { WORLD_GROUND_Y } from './physics.js';

export class GameRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.width = 360;
    this.height = 640;
    this.dpr = 1;
    this.quality = 'high'; // 'low' | 'med' | 'high'
    this.particles = [];
    this.bubbles = [];
    this.photobomb = { active: false, timer: 0, x: 0 };
    this.pigeon = { active: false, x: 0, y: 0, vx: 0 };
    this.time = 0;
    this.resize();
  }

  setQuality(q) {
    this.quality = q;
    this.resize();
  }

  resize() {
    const rect = this.canvas.parentElement?.getBoundingClientRect() || { width: window.innerWidth, height: window.innerHeight };
    const maxDpr = this.quality === 'low' ? 1 : this.quality === 'med' ? 1.5 : 2;
    this.dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
    this.width = Math.max(320, rect.width);
    this.height = Math.max(480, rect.height);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
  }

  spawnParticles(x, y, color, count = 10, kind = 'spark') {
    const cap = this.quality === 'low' ? 3 : this.quality === 'med' ? 0.6 : 1;
    const n = this.quality === 'low' ? Math.min(3, count) : Math.ceil(count * cap);
    for (let i = 0; i < n; i++) {
      let pt = this.particles.find((p) => !p.active);
      if (!pt) {
        if (this.particles.length > 140) break;
        pt = {};
        this.particles.push(pt);
      }
      const ang = Math.random() * Math.PI * 2;
      const spd = 80 + Math.random() * 260;
      pt.active = true;
      pt.kind = kind;
      pt.x = x;
      pt.y = y;
      pt.vx = Math.cos(ang) * spd;
      pt.vy = Math.sin(ang) * spd - 90;
      pt.life = 0.55 + Math.random() * 0.45;
      pt.maxLife = pt.life;
      pt.size = kind === 'confetti' ? 7 : kind === 'feather' ? 10 : 5 + Math.random() * 5;
      pt.color = color;
      pt.rot = Math.random() * Math.PI * 2;
    }
  }

  spawnBubble(x, y, text, color = '#FFF3D6', scale = 1) {
    let b = this.bubbles.find((item) => !item.active);
    if (!b) {
      b = {};
      this.bubbles.push(b);
    }
    b.active = true;
    b.x = x;
    b.y = y;
    b.text = text;
    b.color = color;
    b.scale = scale;
    b.life = 1.05;
    b.maxLife = 1.05;
  }

  triggerPhotobomb() {
    this.photobomb = { active: true, timer: 2.2 };
  }

  triggerPigeon(x, y) {
    this.pigeon = { active: true, x, y, vx: 220 };
  }

  updateFX(dt) {
    this.time += dt;
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) { p.active = false; continue; }
      p.vy += (p.kind === 'feather' ? 140 : 480) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += 5 * dt;
    }
    for (const b of this.bubbles) {
      if (!b.active) continue;
      b.life -= dt;
      b.y -= 55 * dt;
      if (b.life <= 0) b.active = false;
    }
    if (this.photobomb.active) {
      this.photobomb.timer -= dt;
      if (this.photobomb.timer <= 0) this.photobomb.active = false;
    }
    if (this.pigeon.active) {
      this.pigeon.x += this.pigeon.vx * dt;
      this.pigeon.y -= 45 * dt;
      if (this.pigeon.y < -650) this.pigeon.active = false;
    }
  }

  render(physics, spawner, skinId, idleMode = false) {
    const ctx = this.ctx;
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const world = spawner.getWorldForDist(physics.distanceMeters);
    const cam = physics.camera;

    // 1. Sky + Stylized Sun / Moon + Stars (Layer 1 Parallax)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, this.height);
    skyGrad.addColorStop(0, world.skyTop);
    skyGrad.addColorStop(0.58, world.skyMid);
    skyGrad.addColorStop(1, world.skyBot);
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, this.width, this.height);

    this._drawSkyMotifs(ctx, world, cam.x);

    // Camera Transform
    const shakeX = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0;
    const shakeY = cam.shake > 0 ? (Math.random() - 0.5) * cam.shake * 2 : 0;

    // Horizon baseline on screen
    const screenGroundY = this.height * 0.78;
    const zoom = idleMode ? 1 : cam.zoom;

    // 2. Distant Mountains & Ruins Parallax (Layers 2 & 3)
    this._drawParallaxLayers(ctx, world, cam.x, screenGroundY);

    ctx.save();
    ctx.translate(this.width * 0.34 + shakeX, screenGroundY + shakeY);
    ctx.scale(zoom, zoom);
    ctx.translate(-cam.x - 120, -cam.y - 160);

    // 3. Ground Plane
    const viewLeft = cam.x - 500;
    const viewRight = cam.x + this.width / zoom + 600;
    this._drawGround(ctx, world, viewLeft, viewRight);

    // 4. Persepolis Catapult at x = 0
    if (viewLeft < 260) {
      this._drawCatapult(ctx, physics);
    }

    // 5. Trajectory Preview when aiming
    if (physics.phase === 'aim' && !idleMode) {
      const pts = physics.getTrajectoryPreview();
      for (let i = 0; i < pts.length; i++) {
        ctx.fillStyle = `rgba(255, 243, 214, ${0.85 - i * 0.045})`;
        ctx.beginPath();
        ctx.arc(pts[i].x, pts[i].y, Math.max(2.5, 6 - i * 0.25), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 6. Obstacles
    for (const ob of spawner.obstacles) {
      if (!ob.active || ob.x < viewLeft || ob.x > viewRight) continue;
      this._drawObstacle(ctx, ob, world);
    }

    // 7. Pickups (Darics & Gems)
    for (const pk of spawner.pickups) {
      if (!pk.active || pk.x < viewLeft || pk.x > viewRight) continue;
      this._drawPickup(ctx, pk);
    }

    // 8. Cheeky Pigeon event
    if (this.pigeon.active) {
      this._drawPigeon(ctx, this.pigeon.x, this.pigeon.y);
    }

    // 9. Pahlevan Hero!
    const skin = SKINS.find((s) => s.id === skinId) || SKINS[0];
    this._drawPahlevan(ctx, physics.player, skin, idleMode);

    // 10. Particles & Comic Bubbles
    for (const pt of this.particles) {
      if (!pt.active) continue;
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color;
      if (pt.kind === 'feather') {
        ctx.beginPath();
        ctx.ellipse(0, 0, pt.size, pt.size * 0.35, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (pt.kind === 'confetti') {
        ctx.fillRect(-pt.size * 0.5, -pt.size * 0.3, pt.size, pt.size * 0.6);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, pt.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    for (const b of this.bubbles) {
      if (!b.active) continue;
      const alpha = Math.min(1, b.life / 0.35);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(b.x, b.y);
      ctx.scale(b.scale, b.scale);
      ctx.font = 'bold 20px Vazirmatn, Tahoma, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#1E2A5A';
      ctx.strokeText(b.text, 0, 0);
      ctx.fillStyle = b.color;
      ctx.fillText(b.text, 0, 0);
      ctx.restore();
    }

    ctx.restore();

    // 11. Silly Camel Photobomb overlay in corner
    if (this.photobomb.active) {
      this._drawPhotobombCamel(ctx);
    }

    ctx.restore();
  }

  _drawSkyMotifs(ctx, world, camX) {
    // Stylized Faravahar Sun / Yalda Moon
    const sunX = this.width * 0.76 - (camX * 0.015) % 80;
    const sunY = this.height * 0.2;
    ctx.save();
    ctx.fillStyle = world.sunColor;
    ctx.globalAlpha = 0.25;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 58, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.arc(sunX, sunY, 36, 0, Math.PI * 2);
    ctx.fill();

    // Winged Faravahar sun rays on Persepolis / Nowruz
    if (world.motif === 'yalda') {
      // Stars
      ctx.fillStyle = '#FFF3D6';
      for (let i = 0; i < (this.quality === 'low' ? 8 : 20); i++) {
        const sx = ((i * 73 + camX * 0.03) % this.width + this.width) % this.width;
        const sy = 30 + (i * 39) % (this.height * 0.42);
        ctx.globalAlpha = 0.4 + 0.5 * Math.sin(this.time * 2 + i);
        ctx.beginPath();
        ctx.arc(sx, sy, (i % 2) + 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (this.quality !== 'low') {
      ctx.strokeStyle = world.sunColor;
      ctx.globalAlpha = 0.35;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(sunX - 74, sunY);
      ctx.lineTo(sunX - 42, sunY - 6);
      ctx.moveTo(sunX + 74, sunY);
      ctx.lineTo(sunX + 42, sunY - 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawParallaxLayers(ctx, world, camX, groundScreenY) {
    // Layer 2: Distant mountains
    ctx.fillStyle = world.hillFar;
    ctx.beginPath();
    ctx.moveTo(0, this.height);
    for (let x = -40; x <= this.width + 80; x += 60) {
      const wx = x + camX * 0.12;
      const h = 115 + Math.sin(wx * 0.0045) * 42 + Math.cos(wx * 0.011) * 20;
      ctx.lineTo(x, groundScreenY - h);
    }
    ctx.lineTo(this.width, this.height);
    ctx.closePath();
    ctx.fill();

    // Layer 3: Ancient Ruins / Cypress / Lantern silhouettes
    ctx.fillStyle = world.hillNear;
    const span = 220;
    const offset = ((camX * 0.28) % span + span) % span;
    for (let x = -span - offset; x < this.width + span; x += span) {
      // Soft hill base
      ctx.beginPath();
      ctx.arc(x + span * 0.5, groundScreenY + 20, 125, Math.PI, 0);
      ctx.fill();

      if (this.quality !== 'low') {
        if (world.motif === 'persepolis' || world.motif === 'gardens') {
          // Distant Persepolis gate silhouette
          ctx.fillRect(x + 65, groundScreenY - 88, 12, 88);
          ctx.fillRect(x + 115, groundScreenY - 88, 12, 88);
          ctx.fillRect(x + 58, groundScreenY - 96, 76, 12);
        } else if (world.motif === 'desert') {
          // Palm silhouette
          ctx.fillRect(x + 90, groundScreenY - 76, 7, 76);
          ctx.beginPath();
          ctx.ellipse(x + 78, groundScreenY - 78, 18, 5, -0.3, 0, Math.PI * 2);
          ctx.ellipse(x + 108, groundScreenY - 78, 18, 5, 0.3, 0, Math.PI * 2);
          ctx.fill();
        } else if (world.motif === 'yalda') {
          // Glowing hanging lantern
          ctx.fillStyle = '#F2B134';
          ctx.beginPath();
          ctx.arc(x + 100, groundScreenY - 92, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = world.hillNear;
        } else {
          // Nowruz cypress + blossom
          ctx.beginPath();
          ctx.ellipse(x + 95, groundScreenY - 56, 14, 48, 0, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  _drawGround(ctx, world, left, right) {
    const grad = ctx.createLinearGradient(0, WORLD_GROUND_Y, 0, WORLD_GROUND_Y + 260);
    grad.addColorStop(0, world.groundTop);
    grad.addColorStop(1, world.groundBot);
    ctx.fillStyle = grad;
    ctx.fillRect(left, WORLD_GROUND_Y, right - left, 420);

    // Decorative Persian trim border along ground surface
    ctx.fillStyle = world.accent;
    ctx.fillRect(left, WORLD_GROUND_Y, right - left, 8);
    ctx.fillStyle = '#FFF3D6';
    const tileStart = Math.floor(left / 48) * 48;
    for (let x = tileStart; x < right; x += 48) {
      ctx.fillRect(x + 12, WORLD_GROUND_Y + 2, 16, 4);
    }
  }

  _drawCatapult(ctx, physics) {
    ctx.save();
    // Wooden Achaemenid base
    ctx.fillStyle = '#6D3B2A';
    ctx.fillRect(-58, -14, 128, 16);
    ctx.fillStyle = '#F2B134';
    ctx.fillRect(-58, -16, 128, 4);

    // Forked posts
    ctx.fillStyle = '#8B4F32';
    ctx.fillRect(-16, -96, 16, 86);

    // Elastic slingshot bands
    const px = physics.phase === 'aim' ? physics.player.x : -8;
    const py = physics.phase === 'aim' ? physics.player.y : -78;
    ctx.strokeStyle = '#D9663B';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-8, -90);
    ctx.lineTo(px, py);
    ctx.stroke();

    // Front peg
    ctx.fillStyle = '#F2B134';
    ctx.beginPath();
    ctx.arc(-8, -90, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawObstacle(ctx, ob, world) {
    ctx.save();
    ctx.translate(ob.x, ob.y);
    const bounceScale = 1 + ob.hitAnim * 0.25;
    ctx.scale(bounceScale, 2 - bounceScale);

    if (ob.type === 'carpet') {
      const bob = Math.sin(this.time * 4 + ob.phase) * 6;
      ctx.translate(0, bob);
      // Flying carpet with gold fringes
      ctx.fillStyle = '#B71C1C';
      ctx.beginPath();
      ctx.roundRect(-48, -13, 96, 26, 10);
      ctx.fill();
      ctx.strokeStyle = '#F2B134';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#1FB5A8';
      ctx.fillRect(-26, -6, 52, 12);
    } else if (ob.type === 'lamassu') {
      // Cute winged bull statue
      ctx.fillStyle = '#E0C08D';
      ctx.beginPath();
      ctx.roundRect(-36, -24, 72, 68, 12);
      ctx.fill();
      // Turquoise wings
      ctx.fillStyle = '#1FB5A8';
      ctx.beginPath();
      ctx.ellipse(-18, -6, 26, 12, -0.35, 0, Math.PI * 2);
      ctx.fill();
      // Golden beard & crown
      ctx.fillStyle = '#F2B134';
      ctx.fillRect(-20, -34, 40, 12);
      ctx.fillStyle = '#1E2A5A';
      ctx.beginPath();
      ctx.arc(14, -12, 4, 0, Math.PI * 2);
      ctx.fill();
    } else if (ob.type === 'camel') {
      // Cartoon camel ready to sneeze!
      ctx.fillStyle = '#D99B52';
      ctx.beginPath();
      ctx.ellipse(0, 6, 36, 26, 0, 0, Math.PI * 2);
      ctx.fill();
      // Hump
      ctx.beginPath();
      ctx.arc(-6, -18, 18, Math.PI, 0);
      ctx.fill();
      // Neck + goofy face
      ctx.fillRect(20, -34, 14, 34);
      ctx.beginPath();
      ctx.ellipse(32, -36, 14, 10, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1E2A5A';
      ctx.beginPath();
      ctx.arc(36, -38, 3, 0, Math.PI * 2);
      ctx.fill();
    } else if (ob.type === 'cannon') {
      // Pomegranate Cannon
      ctx.rotate(-0.65);
      ctx.fillStyle = '#9E1B32';
      ctx.beginPath();
      ctx.roundRect(-34, -22, 68, 44, 18);
      ctx.fill();
      ctx.fillStyle = '#F2B134';
      ctx.fillRect(22, -24, 14, 48);
      ctx.fillStyle = '#1E2A5A';
      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fill();
    } else if (ob.type === 'fan') {
      // Windcatcher / Giant Fan + Updraft ribbons
      ctx.fillStyle = '#1FB5A8';
      ctx.fillRect(-34, -14, 68, 28);
      ctx.fillStyle = '#FFF3D6';
      ctx.fillRect(-24 + Math.sin(this.time * 18) * 14, -8, 16, 6);
      // Updraft wind lines
      ctx.strokeStyle = 'rgba(255, 243, 214, 0.38)';
      ctx.lineWidth = 3;
      for (let i = -1; i <= 1; i++) {
        const wy = -((this.time * 240 + i * 90) % 340);
        ctx.beginPath();
        ctx.moveTo(i * 20, wy);
        ctx.lineTo(i * 20, wy - 45);
        ctx.stroke();
      }
    } else if (ob.type === 'column') {
      const wob = ob.hitAnim * Math.sin(this.time * 32) * 0.25;
      ctx.rotate(wob);
      ctx.fillStyle = '#E6CFA8';
      ctx.fillRect(-18, -56, 36, 124);
      ctx.fillStyle = '#F2B134';
      ctx.fillRect(-26, -64, 52, 14);
      ctx.fillRect(-22, 54, 44, 14);
    } else if (ob.type === 'div') {
      const bob = Math.sin(this.time * 3 + ob.phase) * 10;
      ctx.translate(0, bob);
      // Friendly balloon Div
      ctx.fillStyle = '#6774C4';
      ctx.beginPath();
      ctx.arc(0, 0, 42, 0, Math.PI * 2);
      ctx.fill();
      // Cute horns
      ctx.fillStyle = '#FFF3D6';
      ctx.beginPath();
      ctx.moveTo(-22, -32); ctx.lineTo(-32, -52); ctx.lineTo(-10, -38); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(22, -32); ctx.lineTo(32, -52); ctx.lineTo(10, -38); ctx.fill();
      // Big goofy smile & eyes
      ctx.fillStyle = '#FFF3D6';
      ctx.beginPath();
      ctx.arc(-13, -6, 8, 0, Math.PI * 2);
      ctx.arc(13, -6, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1E2A5A';
      ctx.beginPath();
      ctx.arc(-12, -6, 4, 0, Math.PI * 2);
      ctx.arc(14, -6, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFF3D6';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 10, 14, 0.1, Math.PI - 0.1);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPickup(ctx, pk) {
    ctx.save();
    const bob = Math.sin(this.time * 5 + pk.bob) * 5;
    ctx.translate(pk.x, pk.y + bob);
    if (pk.kind === 'gem') {
      ctx.fillStyle = '#1FB5A8';
      ctx.beginPath();
      ctx.moveTo(0, -16);
      ctx.lineTo(14, 0);
      ctx.lineTo(0, 16);
      ctx.lineTo(-14, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#FFF3D6';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else {
      // Golden Daric coin
      ctx.fillStyle = '#F2B134';
      ctx.beginPath();
      ctx.arc(0, 0, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#FFF3D6';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#B87233';
      ctx.beginPath();
      ctx.arc(0, 0, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawPahlevan(ctx, p, skin, idleMode) {
    ctx.save();
    ctx.translate(p.x, p.y);
    const breath = idleMode ? Math.sin(this.time * 3.2) * 0.04 : 0;
    ctx.rotate(idleMode ? Math.sin(this.time * 1.8) * 0.04 : p.angle);
    ctx.scale(p.squashX + breath, p.squashY - breath);

    // Simorgh Wing flash aura
    if (p.wingFlash > 0) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, p.wingFlash * 1.8);
      ctx.fillStyle = '#F2B134';
      ctx.beginPath();
      ctx.ellipse(-36, -6, 36, 15, -0.45, 0, Math.PI * 2);
      ctx.ellipse(36, -6, 36, 15, 0.45, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Cape if skin has one
    if (skin.colors.cape) {
      ctx.fillStyle = skin.colors.cape;
      ctx.beginPath();
      ctx.moveTo(-12, -4);
      ctx.lineTo(-42, 18 + Math.sin(p.limbPhase) * 6);
      ctx.lineTo(-16, 22);
      ctx.closePath();
      ctx.fill();
    }

    // Ragdoll floppy legs
    const legSwing = Math.sin(p.limbPhase) * 8;
    ctx.strokeStyle = skin.colors.skin;
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, 18); ctx.lineTo(-14 - legSwing * 0.5, 34);
    ctx.moveTo(10, 18); ctx.lineTo(14 + legSwing * 0.5, 34);
    ctx.stroke();

    // Wobbly Belly + Zurkhaneh Shorts
    ctx.fillStyle = skin.colors.skin;
    ctx.beginPath();
    ctx.ellipse(0, 8, 22, 19, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = skin.colors.shorts;
    ctx.beginPath();
    ctx.ellipse(0, 16, 21, 13, 0, 0, Math.PI);
    ctx.fill();
    ctx.fillStyle = skin.colors.belt;
    ctx.fillRect(-20, 11, 40, 6);

    // Ragdoll arms
    ctx.strokeStyle = skin.colors.skin;
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(-18, 2); ctx.lineTo(-30, -8 + legSwing);
    ctx.moveTo(18, 2); ctx.lineTo(30, -8 - legSwing);
    ctx.stroke();

    // Big Head (larger than body for comedic silhouette!)
    ctx.fillStyle = skin.colors.skin;
    ctx.beginPath();
    ctx.arc(0, -16, 24, 0, Math.PI * 2);
    ctx.fill();

    // Rosy cheeks
    ctx.fillStyle = 'rgba(217, 102, 59, 0.45)';
    ctx.beginPath();
    ctx.arc(-13, -10, 5, 0, Math.PI * 2);
    ctx.arc(13, -10, 5, 0, Math.PI * 2);
    ctx.fill();

    // Headgear / Hat
    ctx.fillStyle = skin.colors.belt;
    ctx.fillRect(-22, -32, 44, 8);
    if (skin.hat === 'horns') {
      ctx.fillStyle = '#FFF3D6';
      ctx.beginPath();
      ctx.moveTo(-14, -34); ctx.lineTo(-22, -50); ctx.lineTo(-6, -38); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(14, -34); ctx.lineTo(22, -50); ctx.lineTo(6, -38); ctx.fill();
    } else if (skin.hat === 'cat_ears') {
      ctx.fillStyle = '#FFF3D6';
      ctx.beginPath();
      ctx.moveTo(-18, -32); ctx.lineTo(-22, -48); ctx.lineTo(-6, -36); ctx.fill();
      ctx.beginPath();
      ctx.moveTo(18, -32); ctx.lineTo(22, -48); ctx.lineTo(6, -36); ctx.fill();
    } else if (skin.hat === 'achaemenid_crown' || skin.hat === 'tiara') {
      ctx.fillStyle = '#F2B134';
      ctx.beginPath();
      ctx.moveTo(-16, -32); ctx.lineTo(-10, -45); ctx.lineTo(0, -37);
      ctx.lineTo(10, -45); ctx.lineTo(16, -32); ctx.fill();
    } else if (skin.hat === 'nowruz_hat') {
      ctx.fillStyle = '#E53935';
      ctx.beginPath();
      ctx.moveTo(-16, -32); ctx.lineTo(0, -56); ctx.lineTo(16, -32); ctx.fill();
    }

    // Eyes (blinking in idle, bulging on impact!)
    const blink = idleMode && (Math.floor(this.time * 0.7) !== Math.floor((this.time + 0.12) * 0.7)) ? false : (idleMode && (this.time % 3.5) < 0.12);
    const eyeR = p.eyeBulge > 0 ? 7.5 : 5;
    if (blink) {
      ctx.strokeStyle = '#1E2A5A';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(-12, -19); ctx.lineTo(-5, -19);
      ctx.moveTo(5, -19); ctx.lineTo(12, -19);
      ctx.stroke();
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(-8, -19, eyeR, 0, Math.PI * 2);
      ctx.arc(8, -19, eyeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1E2A5A';
      ctx.beginPath();
      ctx.arc(-7, -19, eyeR * 0.5, 0, Math.PI * 2);
      ctx.arc(9, -19, eyeR * 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Glorious Floppy Mustache!
    const twitch = idleMode ? Math.sin(this.time * 9) * 0.12 : Math.sin(p.mustacheWhip) * 0.22;
    ctx.fillStyle = skin.colors.hair;
    ctx.save();
    ctx.translate(0, -10);
    ctx.rotate(twitch);
    ctx.beginPath();
    ctx.ellipse(-11, 2, 13, 5, -0.25, 0, Math.PI * 2);
    ctx.ellipse(11, 2, 13, 5, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  _drawPigeon(ctx, x, y) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#90A4AE';
    ctx.beginPath();
    ctx.ellipse(0, 0, 14, 10, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF3D6';
    const flap = Math.sin(this.time * 24) * 10;
    ctx.beginPath();
    ctx.ellipse(-4, -6 + flap * 0.4, 12, 5, -0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#F2B134';
    ctx.beginPath();
    ctx.arc(8, 12, 6, 0, Math.PI * 2); // stolen Daric!
    ctx.fill();
    ctx.restore();
  }

  _drawPhotobombCamel(ctx) {
    const progress = Math.sin(Math.min(1, (2.2 - this.photobomb.timer) * 2.5) * Math.PI * 0.5);
    const out = this.photobomb.timer < 0.4 ? this.photobomb.timer / 0.4 : progress;
    ctx.save();
    ctx.translate(this.width - 70 * out, this.height - 60 * out);
    ctx.rotate(-0.28);
    ctx.fillStyle = '#D99B52';
    ctx.beginPath();
    ctx.ellipse(0, 20, 38, 52, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FFF3D6';
    ctx.beginPath();
    ctx.arc(-10, -8, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1E2A5A';
    ctx.beginPath();
    ctx.arc(-12, -8, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = 'bold 14px Vazirmatn, Tahoma, sans-serif';
    ctx.fillStyle = '#FFF3D6';
    ctx.fillText('سلام! 🐪', -34, -44);
    ctx.restore();
  }
}
