// ============================================================================
// MAIN GAME CONTROLLER (GameScene, Fixed-Timestep Loop, Lifecycle & Input)
// ============================================================================
import { AB_CONFIG, COMIC_REACTIONS } from './config.js';
import { SaveManager } from './save.js';
import { AudioEngine } from './audio.js';
import { PhysicsSystem } from './physics.js';
import { SpawnerSystem } from './spawner.js';
import { GameRenderer } from './renderer.js';
import { EconomyManager } from './economy.js';
import { MissionManager } from './missions.js';
import { ShopManager } from './shop.js';
import { UIManager, fmtNum } from './ui.js';
import { DeviceBridge } from './native-bridge.js';
import { AnalyticsManager } from './analytics.js';

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

class PahlevanGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.save = SaveManager.load();
    this.audio = new AudioEngine();
    this.audio.setSettings(this.save.settings);
    this.physics = new PhysicsSystem();
    this.spawner = new SpawnerSystem();
    this.renderer = new GameRenderer(this.canvas);
    this.renderer.setQuality(this.save.settings.quality);
    this.ui = new UIManager(this);

    this.mode = 'splash'; // 'splash' | 'menu' | 'playing' | 'paused' | 'result'
    this._lastTime = performance.now();
    this._accum = 0;
    this._activePointerId = null;
    this._dragStart = { x: 0, y: 0 };
    this._photobombDone = false;
    this._pigeonDone = false;
    this._recordBrokenThisRun = false;

    this._bindInputs();
    this._bindLifecycle();
    this._boot();
  }

  async _boot() {
    EconomyManager.syncDailyLogin();
    MissionManager.ensureDailyAndWeekly();
    this.ui.applyLocale();

    // Splash animation (< 1.2s fast boot)
    const bar = document.getElementById('splash-bar');
    setTimeout(() => { bar.style.width = '55%'; }, 80);
    setTimeout(() => { bar.style.width = '100%'; }, 420);
    await new Promise((r) => setTimeout(r, 850));

    await this.ui.runOnboardingIfNeeded();
    this.returnToMenu();
    requestAnimationFrame((t) => this._loop(t));
  }

  returnToMenu() {
    this.mode = 'menu';
    this.audio.setMusicMode('menu');
    const bonuses = EconomyManager.getPhysicsBonuses();
    this.physics.reset(bonuses.launchMult, bonuses.bounceMult, bonuses.maxBoosts, bonuses.boostMult, bonuses.magnetRadius, bonuses.comboDuration, bonuses.skinPerk);
    this.spawner.reset();
    this.ui.showScreen('screen-menu');
    this.ui.refreshMenuHUD();

    // Offer Flash Sale at most once per session
    if (ShopManager.shouldOfferFlashSale()) {
      this.ui.showToast('🔥 پیشنهاد ویژه بسته شروع پهلوانی در فروشگاه!');
    }
  }

  startNewRun() {
    this.audio.unlock();
    this.audio.setMusicMode('play');
    this.mode = 'playing';
    this._photobombDone = false;
    this._pigeonDone = false;
    this._recordBrokenThisRun = false;
    this.save = SaveManager.get();

    const bonuses = EconomyManager.getPhysicsBonuses();
    this.physics.reset(bonuses.launchMult, bonuses.bounceMult, bonuses.maxBoosts, bonuses.boostMult, bonuses.magnetRadius, bonuses.comboDuration, bonuses.skinPerk);
    this.spawner.reset();
    this.ui.showScreen('screen-hud');
    this.ui.updateGameplayHUD(this.physics, this.spawner.getWorldForDist(0));
    AnalyticsManager.track('run_started', { skin: EconomyManager.getActiveSkinId() });
  }

  pauseGame() {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.audio.playUiTap();
    document.getElementById('modal-pause').classList.add('active');
  }

  resumeGame() {
    if (this.mode !== 'paused') return;
    this.mode = 'playing';
    this._lastTime = performance.now();
    document.getElementById('modal-pause').classList.remove('active');
  }

  _vibrate(ms) {
    if (SaveManager.get().settings.vibration) DeviceBridge.vibrate(ms);
  }

  _bindInputs() {
    const unlock = () => this.audio.unlock();

    this.canvas.addEventListener('pointerdown', (e) => {
      unlock();
      if (this.mode !== 'playing') return;

      // Tap pigeon if active to reclaim stolen Darics!
      if (this.renderer.pigeon.active) {
        this.renderer.pigeon.active = false;
        this.physics.daricsEarned += 15;
        this.renderer.spawnBubble(this.physics.player.x, this.physics.player.y - 60, '+۱۵ دریک! 🐦', '#F2B134');
        this.audio.playCoin(3);
      }

      if (this.physics.phase === 'aim') {
        this._activePointerId = e.pointerId;
        this._dragStart = { x: e.clientX, y: e.clientY };
        this.physics.aim.dragging = true;
      } else if (this.physics.phase === 'fly' || this.physics.phase === 'flop') {
        this.physics.lastTapTs = performance.now();
        if (this.physics.triggerSimorghBoost()) {
          this.audio.playBoost();
          this._vibrate(24);
          this.renderer.spawnParticles(this.physics.player.x, this.physics.player.y, '#F2B134', 12, 'feather');
          this.renderer.spawnBubble(this.physics.player.x, this.physics.player.y - 45, 'سیمرغ! 🪶', '#1FB5A8');
        }
      }
    });

    window.addEventListener('pointermove', (e) => {
      if (this.mode !== 'playing' || !this.physics.aim.dragging || e.pointerId !== this._activePointerId) return;
      const dx = e.clientX - this._dragStart.x;
      const dy = e.clientY - this._dragStart.y;
      const aim = this.physics.aim;
      // Pull back & down to launch forward & up
      let px = Math.min(-18, Math.max(-aim.maxPull, dx));
      let py = Math.max(12, Math.min(aim.maxPull * 0.85, dy));
      const mag = Math.hypot(px, py);
      if (mag > aim.maxPull) {
        px = (px / mag) * aim.maxPull;
        py = (py / mag) * aim.maxPull;
      }
      aim.pullX = px;
      aim.pullY = py;
    });

    const releaseDrag = (e) => {
      if (!this.physics.aim.dragging || e.pointerId !== this._activePointerId) return;
      this.physics.aim.dragging = false;
      this._activePointerId = null;
      if (this.mode === 'playing' && this.physics.phase === 'aim') {
        this.physics.launch();
        this.audio.playLaunch();
        this._vibrate(30);
        this.renderer.spawnParticles(this.physics.player.x, this.physics.player.y, '#FFF3D6', 10, 'spark');
      }
    };
    window.addEventListener('pointerup', releaseDrag);
    window.addEventListener('pointercancel', releaseDrag);

    window.addEventListener('resize', () => this.renderer.resize());
  }

  _bindLifecycle() {
    const pauseAudio = () => {
      this.audio.setLifecyclePaused(true);
      if (this.mode === 'playing') this.pauseGame();
    };
    const resumeAudio = () => {
      this.audio.setLifecyclePaused(false);
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) pauseAudio();
      else resumeAudio();
    });
    window.addEventListener('blur', pauseAudio);
    window.addEventListener('focus', resumeAudio);

    // Android lifecycle & hardware back hooks
    window.onAndroidLifecycle = (state) => {
      if (state === 'pause') pauseAudio();
      else if (state === 'resume') resumeAudio();
    };
    window.onAndroidBack = () => {
      if (this.ui.activePanel) { this.ui.closePanel(); return true; }
      if (this.mode === 'playing') { this.pauseGame(); return true; }
      if (this.mode === 'paused') { this.resumeGame(); return true; }
      if (this.mode === 'result') { this.returnToMenu(); return true; }
      return false;
    };
    window.setSafeAreaInsets = (topPx, bottomPx) => {
      document.documentElement.style.setProperty('--safe-top', `${topPx}px`);
      document.documentElement.style.setProperty('--safe-bottom', `${bottomPx}px`);
    };
  }

  _loop(now) {
    const rawDt = Math.min(0.05, Math.max(0, (now - this._lastTime) / 1000));
    this._lastTime = now;

    if (this.mode === 'menu') {
      this.renderer.updateFX(rawDt);
      this.renderer.render(this.physics, this.spawner, EconomyManager.getActiveSkinId(), true);
    } else if (this.mode === 'playing') {
      this._accum += rawDt;
      const fixedDt = 1 / 60;
      const events = {
        onPickup: (pk) => {
          if (pk.kind === 'gem') {
            this.physics.gemsEarned += 1;
            this.audio.playPerfect();
            this.renderer.spawnParticles(pk.x, pk.y, '#1FB5A8', 10, 'spark');
            this.renderer.spawnBubble(pk.x, pk.y - 22, '+۱ جم 💎', '#1FB5A8');
          } else {
            this.physics.daricsEarned += 1 + Math.floor(this.physics.combo / 3);
            this.audio.playCoin(this.physics.combo);
            this.renderer.spawnParticles(pk.x, pk.y, '#F2B134', 6, 'spark');
          }
        },
        onObstacleHit: (ob, isPerfect, isBoing) => {
          this._vibrate(20);
          if (ob.type === 'camel') {
            this.audio.playSneeze();
            this.renderer.spawnBubble(ob.x, ob.y - 52, pick(COMIC_REACTIONS.camel), '#FFF3D6');
            this.renderer.spawnParticles(ob.x, ob.y, '#FFF3D6', 14, 'spark');
          } else if (ob.type === 'cannon') {
            this.audio.playBoop();
          } else if (ob.type === 'lamassu') {
            this.audio.playBoop();
            this.renderer.spawnBubble(ob.x, ob.y - 52, pick(COMIC_REACTIONS.boop), '#1FB5A8');
          } else if (ob.type === 'div') {
            this.audio.playBoing(0.85);
            this.renderer.spawnBubble(ob.x, ob.y - 52, pick(COMIC_REACTIONS.div), '#FFF3D6');
          } else {
            this.audio.playBoing(isBoing ? 1.25 : 1);
            const label = isBoing ? 'بویینگ x۱.۵!' : pick(COMIC_REACTIONS.boing);
            this.renderer.spawnBubble(ob.x, ob.y - 48, label, isBoing ? '#F2B134' : '#FFF3D6', isBoing ? 1.25 : 1);
          }
          if (isPerfect) {
            this.audio.playPerfect();
            this.renderer.spawnBubble(this.physics.player.x, this.physics.player.y - 78, `${pick(COMIC_REACTIONS.perfect)} +x۱.۳۵`, '#FFD15C', 1.15);
            this.renderer.spawnParticles(this.physics.player.x, this.physics.player.y, '#F2B134', 14, 'confetti');
          }
        },
        onCannonFire: (x, y) => {
          this.audio.playCannon();
          this._vibrate(40);
          this.renderer.spawnBubble(x, y - 48, pick(COMIC_REACTIONS.cannon), '#FF7043', 1.3);
          this.renderer.spawnParticles(x, y, '#D93848', 18, 'spark');
        },
        onFanLift: (x, y) => {
          this.renderer.spawnParticles(x, y, '#FFF3D6', 2, 'feather');
        },
        onRollingCarpetSave: (x, y) => {
          this.audio.playBoing(1.1);
          this.renderer.spawnBubble(x, y - 54, 'فرش نجات! 🪄', '#1FB5A8', 1.2);
          this.renderer.spawnParticles(x, y, '#F2B134', 14, 'spark');
        },
        onGroundBounce: (x, y) => {
          this.audio.playFlop();
          this._vibrate(18);
          this.renderer.spawnParticles(x, y, '#E5A952', 8, 'spark');
        },
        onSlideDust: (x, y) => {
          this.renderer.spawnParticles(x, y, '#E5A952', 2, 'spark');
        },
        onRunEnd: () => this._handleRunEnded(),
      };

      while (this._accum >= fixedDt && this.mode === 'playing') {
        this.spawner.update(this.physics.camera.x + this.renderer.width, this.physics.distanceMeters);
        this.physics.step(fixedDt, this.spawner.obstacles, this.spawner.pickups, events);
        this._accum -= fixedDt;
      }

      // Live New Record Confetti & Silly Random Events
      const best = SaveManager.get().bestDist;
      if (!this._recordBrokenThisRun && best > 50 && this.physics.distanceMeters > best) {
        this._recordBrokenThisRun = true;
        this.audio.playRecordFanfare();
        this.physics.slowMoTimer = 0.25;
        this.renderer.spawnParticles(this.physics.player.x, this.physics.player.y, '#F2B134', 28, 'confetti');
        this.renderer.spawnBubble(this.physics.player.x, this.physics.player.y - 68, 'رکورد جدید! 🏆', '#F2B134', 1.3);
      }
      if (!this._photobombDone && this.physics.distanceMeters > 180 && Math.random() < 0.008) {
        this._photobombDone = true;
        this.renderer.triggerPhotobomb();
      }
      if (!this._pigeonDone && this.physics.distanceMeters > 110 && Math.random() < 0.008) {
        this._pigeonDone = true;
        this.renderer.triggerPigeon(this.physics.player.x + 120, this.physics.player.y - 60);
      }

      this.audio.setComboIntensity(this.physics.combo);
      this.renderer.updateFX(rawDt);
      this.renderer.render(this.physics, this.spawner, EconomyManager.getActiveSkinId(), false);
      this.ui.updateGameplayHUD(this.physics, this.spawner.getWorldForDist(this.physics.distanceMeters));
    } else {
      this.renderer.updateFX(rawDt);
      this.renderer.render(this.physics, this.spawner, EconomyManager.getActiveSkinId(), false);
    }

    requestAnimationFrame((t) => this._loop(t));
  }

  async _handleRunEnded() {
    if (this.mode !== 'playing') return;
    this.mode = 'paused';
    this.renderer.spawnBubble(this.physics.player.x, this.physics.player.y - 42, pick(COMIC_REACTIONS.flop), '#FFF3D6');

    // Offer 1-time Revive mid-run if distance >= 80m
    if (!this.physics.revivedOnce && this.physics.distanceMeters >= 80) {
      const revived = await this.ui.showRevivePrompt();
      if (revived) {
        this.mode = 'playing';
        this._lastTime = performance.now();
        this.physics.reviveInAir();
        this.audio.playBoost();
        this.renderer.spawnParticles(this.physics.player.x, this.physics.player.y, '#F2B134', 20, 'feather');
        return;
      }
    }

    // Finalize run
    this.mode = 'result';
    this.audio.setMusicMode('result');
    EconomyManager.consumeTrialSkin();
    const summary = EconomyManager.addRunRewards(
      this.physics.distanceMeters,
      this.physics.daricsEarned,
      this.physics.gemsEarned,
      this.physics.maxCombo
    );
    summary.maxCombo = this.physics.maxCombo;

    MissionManager.recordRunStats({
      dist: summary.effectiveDist,
      coins: summary.totalDarics,
      bounces: this.physics.bounces,
      boosts: this.physics.boostsUsed,
      perfects: this.physics.perfects,
      camels: this.physics.camelsHit,
      cannons: this.physics.cannonsHit,
    });

    ShopManager.onRunCompleted();
    AnalyticsManager.track('run_ended', {
      dist: summary.effectiveDist,
      darics: summary.totalDarics,
      maxCombo: summary.maxCombo,
      isNewRecord: summary.isNewRecord,
    });

    await ShopManager.triggerInterstitialIfDue();
    this.ui.showResultScreen(summary);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__pahlevanGame = new PahlevanGame();
});
