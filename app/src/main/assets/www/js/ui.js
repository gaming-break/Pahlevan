// ============================================================================
// UI MANAGER: All menus, modals, localization, shop, wheel, daily, debug panel
// ============================================================================
import {
  AB_CONFIG,
  DAILY_REWARDS,
  DARIC_PACKS,
  GAME_VERSION,
  IAP_PRODUCTS,
  LUCKY_WHEEL_SLICES,
  RESULT_TITLES,
  SKINS,
  UPGRADES,
} from './config.js';
import { SaveManager } from './save.js';
import { EconomyManager, OnlineLeaderboard } from './economy.js';
import { MissionManager } from './missions.js';
import { ShopManager } from './shop.js';
import { AdService, DebugOverrides, DeviceBridge } from './native-bridge.js';
import { AnalyticsManager } from './analytics.js';

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function fmtNum(val) {
  const s = SaveManager.get().settings;
  const formatted = Number(val).toLocaleString('en-US');
  if (!s.persianDigits || s.lang === 'en') return formatted;
  return formatted.replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

const I18N = {
  fa: {
    gameTitle: 'پهلوان پرتاب',
    play: 'شروع بازی',
    daily: 'هدیه روزانه',
    wheel: 'چرخ شانس',
    upgrades: 'ارتقاها',
    skins: 'پهلوانان',
    missions: 'ماموریت‌ها',
    shop: 'فروشگاه',
    leaderboard: 'رتبه‌بندی',
    settings: 'تنظیمات',
  },
  en: {
    gameTitle: 'Pahlevan Launch',
    play: 'PLAY',
    daily: 'Daily',
    wheel: 'Wheel',
    upgrades: 'Upgrades',
    skins: 'Heroes',
    missions: 'Missions',
    shop: 'Shop',
    leaderboard: 'Leaders',
    settings: 'Settings',
  },
};

export class UIManager {
  constructor(game) {
    this.game = game;
    this.activePanel = null;
    this.shopTab = 'gems';
    this.missionTab = 'daily';
    this.leaderTab = 'local';
    this._logoTapCount = 0;
    this._logoTapTimer = null;
    this._wheelAngle = 0;
    this._bindGlobalEvents();
    this._setupMockAdOverlay();
  }

  _el(id) {
    return document.getElementById(id);
  }

  showToast(msg) {
    const t = this._el('toast');
    t.textContent = msg;
    t.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => t.classList.add('hidden'), 2300);
  }

  applyLocale() {
    const s = SaveManager.get().settings;
    document.documentElement.lang = s.lang;
    document.documentElement.dir = s.lang === 'fa' ? 'rtl' : 'ltr';
    const dict = I18N[s.lang] || I18N.fa;
    document.querySelectorAll('[data-i18n]').forEach((el) => {
      const k = el.getAttribute('data-i18n');
      if (dict[k]) el.textContent = dict[k];
    });
  }

  _bindGlobalEvents() {
    this._el('btn-play').onclick = () => {
      this.game.audio.playUiTap();
      this.game.startNewRun();
    };
    this._el('btn-top-daric').onclick = () => { this.shopTab = 'darics'; this.openPanel('shop'); };
    this._el('btn-top-gem').onclick = () => { this.shopTab = 'gems'; this.openPanel('shop'); };
    this._el('btn-remove-ads-chip').onclick = () => { this.shopTab = 'remove_ads'; this.openPanel('shop'); };
    this._el('btn-daily').onclick = () => this.openPanel('daily');
    this._el('btn-wheel').onclick = () => this.openPanel('wheel');
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.onclick = () => this.openPanel(btn.getAttribute('data-nav'));
    });

    this._el('btn-panel-close').onclick = () => this.closePanel();

    // Hidden Debug Panel: 5 taps on logo
    this._el('logo-debug-tap').onclick = () => {
      this._logoTapCount++;
      clearTimeout(this._logoTapTimer);
      this._logoTapTimer = setTimeout(() => { this._logoTapCount = 0; }, 1600);
      if (this._logoTapCount >= 5) {
        this._logoTapCount = 0;
        this.openPanel('debug');
      }
    };

    // Pause Menu
    this._el('btn-pause').onclick = () => this.game.pauseGame();
    this._el('btn-resume').onclick = () => this.game.resumeGame();
    this._el('btn-pause-restart').onclick = () => this.game.startNewRun();
    this._el('btn-pause-home').onclick = () => this.game.returnToMenu();
    this._el('btn-pause-sound').onclick = () => {
      const save = SaveManager.get();
      save.settings.muted = !save.settings.muted;
      SaveManager.save();
      this.game.audio.setSettings(save.settings);
      this._el('btn-pause-sound').textContent = save.settings.muted ? '🔇 صدا: بی‌صدا' : '🔊 صدا: روشن';
    };

    // Result Screen
    this._el('btn-result-again').onclick = () => {
      this.game.audio.playUiTap();
      this.game.startNewRun();
    };
    this._el('btn-result-home').onclick = () => {
      this.game.audio.playUiTap();
      this.game.returnToMenu();
    };
    this._el('btn-result-share').onclick = () => {
      const dist = this._lastRunSummary?.effectiveDist || 0;
      const text = `من توی بازی پهلوان پرتاب ${fmtNum(dist)} متر پرواز کردم! 💪🪶 ببین می‌تونی رکوردم رو بزنی؟`;
      const shared = DeviceBridge.shareText(text);
      if (!shared) this.showToast('متن امتیاز آماده اشتراک‌گذاری شد!');
    };
    this._el('btn-result-double').onclick = async () => {
      const btn = this._el('btn-result-double');
      btn.disabled = true;
      const res = await AdService.showRewarded('result_double_coins');
      if (res.ok && res.rewarded && this._lastRunSummary) {
        const extra = this._lastRunSummary.totalDarics;
        const save = SaveManager.get();
        save.darics += extra;
        save.totalCoins += extra;
        SaveManager.save();
        this._lastRunSummary.doubled = true;
        this._el('res-coins').textContent = `+${fmtNum(extra * 2)}`;
        this.game.audio.playPurchaseFanfare();
        this.showToast(`🎉 ${fmtNum(extra)} دریک اضافه دریافت شد!`);
        AnalyticsManager.track('rewarded_ad_completed', { placement: 'result_double_coins' });
      } else {
        btn.disabled = false;
        this.showToast('ویدیو آماده نبود یا کامل نشد');
      }
    };
  }

  _setupMockAdOverlay() {
    window.__showMockAdOverlay = (kind, placement) => new Promise((resolve) => {
      const modal = this._el('modal-mock-ad');
      const btn = this._el('btn-mock-ad-close');
      const timerEl = this._el('mock-ad-timer');
      this._el('mock-ad-title').textContent = kind === 'rewarded'
        ? `تماشای ویدیو (${placement})`
        : 'تبلیغ میان‌برنامه (شبیه‌ساز)';
      modal.classList.add('active');
      let sec = kind === 'rewarded' ? 3 : 2;
      btn.disabled = true;
      btn.textContent = 'در حال پخش...';
      timerEl.textContent = `${fmtNum(sec)} ثانیه باقی‌مانده`;
      const iv = setInterval(() => {
        sec--;
        if (sec > 0) {
          timerEl.textContent = `${fmtNum(sec)} ثانیه باقی‌مانده`;
        } else {
          clearInterval(iv);
          timerEl.textContent = 'تکمیل شد!';
          btn.disabled = false;
          btn.textContent = 'دریافت جایزه / بستن';
        }
      }, 900);
      btn.onclick = () => {
        clearInterval(iv);
        modal.classList.remove('active');
        resolve({ ok: true, rewarded: true, shown: true });
      };
    });
  }

  showScreen(name) {
    ['screen-splash', 'screen-onboarding', 'screen-menu', 'screen-hud', 'screen-result', 'modal-pause', 'modal-revive'].forEach((id) => {
      this._el(id).classList.toggle('active', id === name);
    });
  }

  refreshMenuHUD() {
    this.applyLocale();
    const save = SaveManager.get();
    this._el('hud-darics').textContent = fmtNum(save.darics);
    this._el('hud-gems').textContent = fmtNum(save.gems);
    this._el('hud-level').textContent = `سطح ${fmtNum(save.level)}`;
    const xpReq = EconomyManager.getXpForNextLevel(save.level);
    this._el('hud-xp-fill').style.width = `${Math.min(100, (save.xp / xpReq) * 100)}%`;
    this._el('menu-best').textContent = fmtNum(save.bestDist);
    this._el('menu-streak').textContent = fmtNum(save.daily.streak || 1);
    this._el('btn-remove-ads-chip').classList.toggle('hidden', ShopManager.isAdsRemoved());

    this._el('dot-daily').classList.toggle('visible', EconomyManager.canClaimDaily());
    this._el('dot-wheel').classList.toggle('visible', EconomyManager.getWheelCooldownRemainingSec() === 0);
    this._el('dot-missions').classList.toggle('visible', MissionManager.hasClaimableAny());
  }

  updateGameplayHUD(physics, world) {
    this._el('play-dist').textContent = fmtNum(physics.distanceMeters);
    this._el('play-coins').textContent = fmtNum(physics.daricsEarned);
    this._el('play-world-pill').textContent = SaveManager.get().settings.lang === 'en' ? world.nameEn : world.nameFa;

    // Feather charges
    const wrap = this._el('play-boosts');
    let html = '';
    for (let i = 0; i < physics.maxBoosts; i++) {
      html += `<span class="feather-pip ${i < physics.boostsLeft ? '' : 'used'}">🪶</span>`;
    }
    wrap.innerHTML = html;

    const comboWrap = this._el('play-combo-wrap');
    if (physics.combo >= 2 && physics.comboTimer > 0) {
      comboWrap.classList.remove('hidden');
      this._el('play-combo-text').textContent = `x${fmtNum(physics.combo)} کمبو!`;
      this._el('play-combo-bar').style.width = `${Math.max(0, (physics.comboTimer / physics.comboDuration) * 100)}%`;
    } else {
      comboWrap.classList.add('hidden');
    }

    this._el('aim-hint').classList.toggle('hidden', physics.phase !== 'aim');
    this._el('boost-hint').classList.toggle('hidden', !(physics.phase === 'fly' && physics.boostsLeft > 0 && physics.distanceMeters < 55));
  }

  showResultScreen(summary) {
    this._lastRunSummary = summary;
    this.showScreen('screen-result');
    this._el('res-record-banner').classList.toggle('hidden', !summary.isNewRecord);
    const stars = summary.effectiveDist >= 900 ? '⭐⭐⭐' : summary.effectiveDist >= 350 ? '⭐⭐' : '⭐';
    this._el('res-stars').textContent = stars;
    let titleObj = RESULT_TITLES[0];
    for (const t of RESULT_TITLES) if (summary.effectiveDist >= t.min) titleObj = t;
    this._el('res-title').textContent = SaveManager.get().settings.lang === 'en' ? titleObj.en : titleObj.fa;
    this._el('res-dist').textContent = `${fmtNum(summary.effectiveDist)} متر`;
    this._el('res-best').textContent = `${fmtNum(SaveManager.get().bestDist)} متر`;
    this._el('res-combo').textContent = `x${fmtNum(summary.maxCombo)}`;

    const dblBtn = this._el('btn-result-double');
    dblBtn.disabled = summary.totalDarics <= 0;

    // Animated coin count-up
    const coinsEl = this._el('res-coins');
    let cur = 0;
    const target = summary.totalDarics;
    const step = Math.max(1, Math.ceil(target / 24));
    const iv = setInterval(() => {
      cur = Math.min(target, cur + step);
      coinsEl.textContent = `+${fmtNum(cur)}`;
      if (cur >= target) clearInterval(iv);
    }, 28);
  }

  showRevivePrompt() {
    return new Promise((resolve) => {
      const modal = this._el('modal-revive');
      const bar = this._el('revive-timer-fill');
      modal.classList.add('active');
      let pct = 100;
      bar.style.width = '100%';
      const iv = setInterval(() => {
        pct -= 2.5;
        bar.style.width = `${Math.max(0, pct)}%`;
        if (pct <= 0) {
          clearInterval(iv);
          modal.classList.remove('active');
          resolve(false);
        }
      }, 100);

      this._el('btn-revive-skip').onclick = () => {
        clearInterval(iv);
        modal.classList.remove('active');
        resolve(false);
      };
      this._el('btn-revive-watch').onclick = async () => {
        clearInterval(iv);
        const res = await AdService.showRewarded('revive_mid_run');
        modal.classList.remove('active');
        if (res.ok && res.rewarded) {
          AnalyticsManager.track('rewarded_ad_completed', { placement: 'revive_mid_run' });
          resolve(true);
        } else {
          this.showToast('ویدیو پخش نشد!');
          resolve(false);
        }
      };
    });
  }

  runOnboardingIfNeeded() {
    const save = SaveManager.get();
    if (save.tutorialDone) return Promise.resolve();
    return new Promise((resolve) => {
      const steps = [
        { art: '🏹', title: 'بکش و پرتاب کن!', desc: 'روی منجنیق بکش و رها کن تا پهلوان با سرعت پرتاب بشه!' },
        { art: '🪶', title: 'پرواز سیمرغ در هوا!', desc: 'وسط پرواز روی صفحه ضربه بزن تا با پر سیمرغ اوج بگیری و ضربه عالی بزنی!' },
        { art: '🪙', title: 'دریک و کمبو جمع کن!', desc: 'روی فرش پرنده، شتر عطسه‌کن و دیوها بپر تا رکورد بزنی!' },
      ];
      let idx = 0;
      const renderStep = () => {
        const s = steps[idx];
        this._el('tut-step-badge').textContent = `${fmtNum(idx + 1)} از ۳`;
        this._el('tut-art').textContent = s.art;
        this._el('tut-title').textContent = s.title;
        this._el('tut-desc').textContent = s.desc;
        this._el('btn-tut-next').textContent = idx === 2 ? 'بزن بریم! 💪' : 'بعدی';
      };
      this.showScreen('screen-onboarding');
      renderStep();
      const finish = () => {
        save.tutorialDone = true;
        SaveManager.save();
        resolve();
      };
      this._el('btn-tut-skip').onclick = finish;
      this._el('btn-tut-next').onclick = () => {
        this.game.audio.playUiTap();
        idx++;
        if (idx >= steps.length) finish();
        else renderStep();
      };
    });
  }

  confirmDialog(title, desc) {
    return new Promise((resolve) => {
      const modal = this._el('modal-confirm');
      this._el('confirm-title').textContent = title;
      this._el('confirm-desc').textContent = desc;
      modal.classList.add('active');
      this._el('btn-confirm-yes').onclick = () => { modal.classList.remove('active'); resolve(true); };
      this._el('btn-confirm-no').onclick = () => { modal.classList.remove('active'); resolve(false); };
    });
  }

  openPanel(name) {
    this.game.audio.playUiTap();
    this.activePanel = name;
    this._el('modal-panel').classList.add('active');
    this.renderPanel();
  }

  closePanel() {
    this.game.audio.playUiTap();
    this.activePanel = null;
    this._el('modal-panel').classList.remove('active');
    this.refreshMenuHUD();
  }

  renderPanel() {
    const body = this._el('panel-body');
    const title = this._el('panel-title');
    if (!this.activePanel) return;

    if (this.activePanel === 'upgrades') {
      title.textContent = '⚡ ارتقای پهلوان';
      this._renderUpgrades(body);
    } else if (this.activePanel === 'skins') {
      title.textContent = '🦸 پهلوانان و لباس‌ها';
      this._renderSkins(body);
    } else if (this.activePanel === 'missions') {
      title.textContent = '📜 ماموریت‌ها و دستاوردها';
      this._renderMissions(body);
    } else if (this.activePanel === 'shop') {
      title.textContent = '🛒 فروشگاه بازارچه';
      this._renderShop(body);
    } else if (this.activePanel === 'daily') {
      title.textContent = '🎁 تقویم هدیه ۷ روزه';
      this._renderDaily(body);
    } else if (this.activePanel === 'wheel') {
      title.textContent = '🎡 چرخ شانس تخت جمشید';
      this._renderWheel(body);
    } else if (this.activePanel === 'leaderboard') {
      title.textContent = '🏅 تالار پهلوانان';
      this._renderLeaderboard(body);
    } else if (this.activePanel === 'settings') {
      title.textContent = '⚙️ تنظیمات و پشتیبانی';
      this._renderSettings(body);
    } else if (this.activePanel === 'debug') {
      title.textContent = '🛠️ پنل دیباگ (NativeBridge)';
      this._renderDebug(body);
    }
  }

  _renderUpgrades(body) {
    const save = SaveManager.get();
    body.innerHTML = UPGRADES.map((u) => {
      const lvl = save.upgrades[u.id] || 1;
      const cost = EconomyManager.getUpgradeCost(u.id);
      const pct = (lvl / u.maxLevel) * 100;
      return `
        <div class="p-card">
          <div class="p-card-info">
            <h4>${u.icon} ${u.nameFa} <small>(سطح ${fmtNum(lvl)}/${fmtNum(u.maxLevel)})</small></h4>
            <p>${u.descFa}</p>
            <div class="prog-track"><div class="prog-fill" style="width:${pct}%"></div></div>
          </div>
          <button class="btn-primary btn-sm" data-upg="${u.id}" ${cost === null ? 'disabled' : ''}>
            ${cost === null ? 'حداکثر ✅' : `🪙 ${fmtNum(cost)}`}
          </button>
        </div>
      `;
    }).join('');

    body.querySelectorAll('[data-upg]').forEach((btn) => {
      btn.onclick = () => {
        const res = EconomyManager.buyUpgrade(btn.getAttribute('data-upg'));
        if (res.ok) {
          this.game.audio.playPurchaseFanfare();
          this.showToast('ارتقا انجام شد! 💪');
        } else if (res.reason === 'no_darics') {
          this.showToast('دریک کافی نداری!');
        }
        this.renderPanel();
        this.refreshMenuHUD();
      };
    });
  }

  _renderSkins(body) {
    const save = SaveManager.get();
    body.innerHTML = SKINS.map((s) => {
      const owned = save.unlockedSkins.includes(s.id);
      const selected = save.selectedSkin === s.id;
      const costLabel = s.costType === 'daric' ? `🪙 ${fmtNum(s.cost)}` : `💎 ${fmtNum(s.cost)}`;
      return `
        <div class="p-card ${selected ? 'highlight' : ''}">
          <div class="skin-swatch" style="background:${s.colors.shorts};color:${s.colors.belt}">🦁</div>
          <div class="p-card-info">
            <h4>${s.nameFa}</h4>
            <p>${s.perkFa}</p>
          </div>
          <div style="display:flex;flex-direction:column;gap:4px">
            <button class="btn-primary btn-sm" data-skin="${s.id}">
              ${selected ? 'انتخاب شده ✓' : owned ? 'انتخاب' : costLabel}
            </button>
            ${!owned ? `<button class="btn-secondary btn-sm" data-trial="${s.id}">🎬 تست رایگان</button>` : ''}
          </div>
        </div>
      `;
    }).join('');

    body.querySelectorAll('[data-skin]').forEach((btn) => {
      btn.onclick = () => {
        const res = EconomyManager.buyOrSelectSkin(btn.getAttribute('data-skin'));
        if (res.ok) {
          this.game.audio.playPurchaseFanfare();
          this.showToast(res.action === 'unlocked' ? 'پهلوان جدید باز شد! 🎉' : 'پهلوان انتخاب شد!');
        } else {
          this.showToast(res.reason === 'no_gems' ? 'جم کافی نداری!' : 'دریک کافی نداری!');
        }
        this.renderPanel();
        this.refreshMenuHUD();
      };
    });

    body.querySelectorAll('[data-trial]').forEach((btn) => {
      btn.onclick = async () => {
        const skinId = btn.getAttribute('data-trial');
        const res = await AdService.showRewarded('skin_trial');
        if (res.ok && res.rewarded) {
          EconomyManager.setTrialSkin(skinId);
          this.closePanel();
          this.game.startNewRun();
          this.showToast('لباس آزمایشی برای این دست فعال شد! 🪶');
        }
      };
    });
  }

  _renderMissions(body) {
    const tabs = `
      <div class="tabs-row">
        <button class="tab-btn ${this.missionTab === 'daily' ? 'active' : ''}" data-mtab="daily">روزانه و هفتگی</button>
        <button class="tab-btn ${this.missionTab === 'ach' ? 'active' : ''}" data-mtab="ach">دستاوردها (${fmtNum(22)})</button>
      </div>
    `;
    let itemsHtml = '';
    if (this.missionTab === 'daily') {
      const daily = MissionManager.getDailyMissions();
      const weekly = MissionManager.getWeeklyMissions();
      itemsHtml = [...daily.map((m) => ({ ...m, scope: 'daily' })), ...weekly.map((m) => ({ ...m, scope: 'weekly' }))].map((m) => `
        <div class="p-card ${m.ready ? 'highlight' : ''}">
          <div class="p-card-info">
            <h4>${m.titleFa}</h4>
            <p>${fmtNum(m.progress)} / ${fmtNum(m.target)} — جایزه: ${m.rewardType === 'gem' ? '💎' : '🪙'} ${fmtNum(m.reward)}</p>
            <div class="prog-track"><div class="prog-fill" style="width:${(m.progress / m.target) * 100}%"></div></div>
          </div>
          <button class="btn-primary btn-sm" data-claim-scope="${m.scope}" data-claim-id="${m.id}" ${m.ready ? '' : 'disabled'}>
            ${m.claimed ? 'گرفته شد ✓' : m.ready ? 'دریافت!' : 'در حال انجام'}
          </button>
        </div>
      `).join('');
    } else {
      itemsHtml = MissionManager.getAchievements().map((a) => `
        <div class="p-card ${a.ready ? 'highlight' : ''}">
          <div class="p-card-info">
            <h4>${a.titleFa}</h4>
            <p>${fmtNum(a.progress)} / ${fmtNum(a.target)} — جایزه: ${a.rewardType === 'gem' ? '💎' : '🪙'} ${fmtNum(a.reward)}</p>
            <div class="prog-track"><div class="prog-fill" style="width:${(a.progress / a.target) * 100}%"></div></div>
          </div>
          <button class="btn-primary btn-sm" data-claim-scope="ach" data-claim-id="${a.id}" ${a.ready ? '' : 'disabled'}>
            ${a.claimed ? 'باز شد ✓' : a.ready ? 'دریافت!' : 'قفل'}
          </button>
        </div>
      `).join('');
    }

    body.innerHTML = tabs + itemsHtml;
    body.querySelectorAll('[data-mtab]').forEach((b) => {
      b.onclick = () => { this.missionTab = b.getAttribute('data-mtab'); this.renderPanel(); };
    });
    body.querySelectorAll('[data-claim-id]').forEach((b) => {
      b.onclick = () => {
        const res = MissionManager.claim(b.getAttribute('data-claim-scope'), b.getAttribute('data-claim-id'));
        if (res) {
          this.game.audio.playPurchaseFanfare();
          this.showToast('جایزه ماموریت دریافت شد! 🎉');
          this.renderPanel();
          this.refreshMenuHUD();
        }
      };
    });
  }

  _renderShop(body) {
    const save = SaveManager.get();
    const evt = ShopManager.getCurrentSeasonalEvent();
    const freeSec = ShopManager.getShopFreeAdRemainingSec();
    const tabs = `
      <div class="p-card highlight" style="border-color:${evt.color}">
        <div class="p-card-info"><h4>${evt.titleFa}</h4><p>${evt.descFa}</p></div>
        <button class="btn-reward btn-sm" id="btn-shop-free-ad" ${freeSec > 0 ? 'disabled' : ''}>
          ${freeSec > 0 ? `${fmtNum(Math.ceil(freeSec / 60))} دقیقه` : `🎬 +${fmtNum(AB_CONFIG.SHOP_FREE_GEMS)}💎`}
        </button>
      </div>
      <div class="tabs-row">
        <button class="tab-btn ${this.shopTab === 'gems' ? 'active' : ''}" data-stab="gems">💎 جم</button>
        <button class="tab-btn ${this.shopTab === 'darics' ? 'active' : ''}" data-stab="darics">🪙 دریک</button>
        <button class="tab-btn ${this.shopTab === 'offers' ? 'active' : ''}" data-stab="offers">🔥 پیشنهادها</button>
        <button class="tab-btn ${this.shopTab === 'remove_ads' ? 'active' : ''}" data-stab="remove_ads">🚫 بدون تبلیغ</button>
      </div>
    `;

    let list = '';
    if (this.shopTab === 'gems') {
      const firstMult = !save.monetization.firstPurchaseUsed ? '<span class="p-badge best">خرید اول ۲ برابر!</span>' : '';
      list = firstMult + IAP_PRODUCTS.filter((p) => p.type === 'gem_pack').map((p) => `
        <div class="p-card">
          <div class="p-card-info">
            ${p.badge === 'popular' ? '<span class="p-badge popular">محبوب‌ترین</span>' : ''}
            ${p.badge === 'best_value' ? '<span class="p-badge best">بهترین ارزش</span>' : ''}
            <h4>💎 ${fmtNum(p.gems)} جم ${p.bonus ? `+ ${fmtNum(p.bonus)} هدیه` : ''}</h4>
            <p>${p.titleFa}</p>
          </div>
          <button class="btn-primary btn-sm" data-iap="${p.id}">
            ${p.anchorToman ? `<span class="anchor-price">${fmtNum(p.anchorToman)}</span>` : ''}${fmtNum(p.priceToman)} تومان
          </button>
        </div>
      `).join('');
    } else if (this.shopTab === 'darics') {
      list = DARIC_PACKS.map((d) => `
        <div class="p-card">
          <div class="p-card-info">
            <h4>🪙 ${fmtNum(d.darics)} دریک</h4>
            <p>${d.titleFa}</p>
          </div>
          <button class="btn-secondary btn-sm" data-dpack="${d.id}">💎 ${fmtNum(d.gemCost)}</button>
        </div>
      `).join('');
    } else if (this.shopTab === 'offers') {
      list = IAP_PRODUCTS.filter((p) => p.type === 'starter_pack' || p.type === 'vip_pass').map((p) => {
        const owned = (p.id === 'starter_pack' && save.monetization.starterBought) || (p.id === 'vip_pass' && save.monetization.vipPass);
        return `
          <div class="p-card highlight">
            <div class="p-card-info">
              <span class="p-badge best">${p.id === 'starter_pack' ? 'فقط یک‌بار (۲۴ ساعته)' : 'اشتراک ویژه'}</span>
              <h4>${p.titleFa}</h4>
              <p>${p.id === 'starter_pack' ? 'لباس سیمرغ + ۱۰۰ جم + ۱۵۰۰ دریک + ۲۴ ساعت بدون تبلیغ' : '۲ برابر دریک همیشگی + ۱۵ جم روزانه + لباس حاجی فیروز'}</p>
            </div>
            <button class="btn-primary btn-sm" data-iap="${p.id}" ${owned ? 'disabled' : ''}>
              ${owned ? 'فعال ✓' : `${fmtNum(p.priceToman)} تومان`}
            </button>
          </div>
        `;
      }).join('');
    } else {
      const rem = IAP_PRODUCTS.find((p) => p.id === 'remove_ads');
      list = `
        <div class="p-card highlight">
          <div class="p-card-info">
            <h4>${rem.titleFa}</h4>
            <p>حذف همیشگی تبلیغات میان‌برنامه + ۳۰ جم هدیه</p>
          </div>
          <button class="btn-primary btn-sm" data-iap="remove_ads" ${save.monetization.removeAds ? 'disabled' : ''}>
            ${save.monetization.removeAds ? 'خریداری شده ✓' : `${fmtNum(rem.priceToman)} تومان`}
          </button>
        </div>
      `;
    }

    list += `<button class="btn-ghost full" id="btn-restore-iap">♻️ بازیابی خریدهای قبلی (کافه‌بازار)</button>`;
    body.innerHTML = tabs + list;

    body.querySelector('#btn-shop-free-ad').onclick = async () => {
      const res = await ShopManager.claimFreeShopAdReward();
      if (res.ok) {
        this.game.audio.playPurchaseFanfare();
        this.showToast(`+${fmtNum(res.gems)} جم و +${fmtNum(res.darics)} دریک دریافت شد!`);
        this.renderPanel();
        this.refreshMenuHUD();
      } else {
        this.showToast('تبلیغ هنوز آماده نیست');
      }
    };

    body.querySelectorAll('[data-stab]').forEach((b) => {
      b.onclick = () => { this.shopTab = b.getAttribute('data-stab'); this.renderPanel(); };
    });

    body.querySelectorAll('[data-iap]').forEach((b) => {
      b.onclick = async () => {
        const id = b.getAttribute('data-iap');
        const p = IAP_PRODUCTS.find((x) => x.id === id);
        const confirmed = await this.confirmDialog('تأیید خرید کافه‌بازار', `آیا مایل به خرید «${p.titleFa}» به مبلغ ${fmtNum(p.priceToman)} تومان هستید؟`);
        if (!confirmed) return;
        const res = await ShopManager.buyIap(id);
        if (res.ok) {
          this.game.audio.playPurchaseFanfare();
          this.showToast('خرید با موفقیت انجام شد! 🎉');
          this.renderPanel();
          this.refreshMenuHUD();
        } else {
          this.showToast(res.canceled ? 'خرید لغو شد' : 'خطا در پرداخت');
        }
      };
    });

    body.querySelectorAll('[data-dpack]').forEach((b) => {
      b.onclick = () => {
        const res = ShopManager.buyDaricPack(b.getAttribute('data-dpack'));
        if (res.ok) {
          this.game.audio.playPurchaseFanfare();
          this.showToast('دریک به کیف پول اضافه شد! 🪙');
          this.renderPanel();
          this.refreshMenuHUD();
        } else {
          this.showToast('جم کافی نداری!');
        }
      };
    });

    body.querySelector('#btn-restore-iap').onclick = async () => {
      const res = await ShopManager.restorePurchases();
      this.showToast(res.count > 0 ? `${fmtNum(res.count)} خرید بازیابی شد!` : 'خرید فعال قبلی یافت نشد');
      this.renderPanel();
      this.refreshMenuHUD();
    };
  }

  _renderDaily(body) {
    const save = SaveManager.get();
    const curDay = save.daily.streak || 1;
    const canClaim = EconomyManager.canClaimDaily();
    body.innerHTML = `
      <p style="margin:0;font-size:13px">هر روز سر بزن تا در روز هفتم جایزه بزرگ رو بگیری! 🔥</p>
      <div class="daily-grid">
        ${DAILY_REWARDS.map((r, i) => {
          const dayNum = i + 1;
          const isCur = dayNum === curDay;
          const isClaimed = save.daily.claimedDays.includes(dayNum) || (isCur && !canClaim);
          return `
            <div class="daily-day ${isCur ? 'current' : ''} ${isClaimed ? 'claimed' : ''} ${dayNum === 7 ? 'day7' : ''}">
              <strong>روز ${fmtNum(dayNum)}</strong>
              <div style="font-size:20px;margin:4px 0">${r.type === 'gem' ? '💎' : r.type === 'mega' ? '👑' : '🪙'}</div>
              <span>${r.labelFa}</span>
            </div>
          `;
        }).join('')}
      </div>
      <button id="btn-claim-daily" class="btn-primary full" ${canClaim ? '' : 'disabled'}>
        ${canClaim ? '🎁 دریافت هدیه امروز!' : 'هدیه امروز دریافت شده ✓'}
      </button>
    `;
    body.querySelector('#btn-claim-daily').onclick = () => {
      const reward = EconomyManager.claimDailyReward();
      if (reward) {
        this.game.audio.playPurchaseFanfare();
        this.showToast(`هدیه روز دریافت شد: ${reward.labelFa} 🎉`);
        this.renderPanel();
        this.refreshMenuHUD();
      }
    };
  }

  _renderWheel(body) {
    const cd = EconomyManager.getWheelCooldownRemainingSec();
    body.innerHTML = `
      <div class="wheel-wrap">
        <div class="wheel-pointer">🔻</div>
        <canvas id="wheel-canvas" width="260" height="260"></canvas>
        <button id="btn-spin-free" class="btn-primary full" ${cd > 0 ? 'disabled' : ''}>
          ${cd > 0 ? `چرخش بعدی: ${fmtNum(Math.ceil(cd / 60))} دقیقه دیگر` : '🎡 چرخش رایگان!'}
        </button>
        <button id="btn-spin-ad" class="btn-reward full">🎬 چرخش اضافه (تماشای ویدیو)</button>
      </div>
    `;
    const canvas = body.querySelector('#wheel-canvas');
    const ctx = canvas.getContext('2d');
    const n = LUCKY_WHEEL_SLICES.length;
    const arc = (Math.PI * 2) / n;
    LUCKY_WHEEL_SLICES.forEach((s, i) => {
      const a0 = i * arc - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(130, 130);
      ctx.arc(130, 130, 122, a0, a0 + arc);
      ctx.fillStyle = s.color;
      ctx.fill();
      ctx.strokeStyle = '#FFF3D6';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.save();
      ctx.translate(130, 130);
      ctx.rotate(a0 + arc / 2);
      ctx.fillStyle = '#FFF3D6';
      ctx.font = 'bold 12px Vazirmatn, Tahoma';
      ctx.textAlign = 'right';
      ctx.fillText(s.labelFa, 110, 4);
      ctx.restore();
    });

    const doSpin = (viaAd) => {
      const res = EconomyManager.spinWheel(viaAd);
      if (!res) return;
      const sliceDeg = 360 / n;
      const targetDeg = 360 * 5 + (360 - (res.index * sliceDeg + sliceDeg / 2));
      this._wheelAngle += targetDeg;
      canvas.style.transform = `rotate(${this._wheelAngle}deg)`;
      setTimeout(() => {
        this.game.audio.playPurchaseFanfare();
        this.showToast(`برنده شدی: ${res.slice.labelFa} 🎉`);
        this.refreshMenuHUD();
        if (this.activePanel === 'wheel') this.renderPanel();
      }, 3300);
    };

    body.querySelector('#btn-spin-free').onclick = () => doSpin(false);
    body.querySelector('#btn-spin-ad').onclick = async () => {
      const adRes = await AdService.showRewarded('lucky_wheel_extra');
      if (adRes.ok && adRes.rewarded) doSpin(true);
    };
  }

  async _renderLeaderboard(body) {
    const save = SaveManager.get();
    const tabs = `
      <div class="tabs-row">
        <button class="tab-btn ${this.leaderTab === 'local' ? 'active' : ''}" data-ltab="local">رکوردهای محلی</button>
        <button class="tab-btn ${this.leaderTab === 'online' ? 'active' : ''}" data-ltab="online">برترین‌های آنلاین</button>
      </div>
    `;
    const rows = this.leaderTab === 'local'
      ? save.leaderboardLocal
      : await OnlineLeaderboard.fetchTopScores();
    const html = rows.map((r, i) => `
      <div class="p-card ${r.isMe || r.name === 'شما' ? 'highlight' : ''}">
        <div class="p-card-info"><h4>#${fmtNum(i + 1)} ${r.name}</h4></div>
        <strong>${fmtNum(r.dist)} متر</strong>
      </div>
    `).join('');
    body.innerHTML = tabs + html;
    body.querySelectorAll('[data-ltab]').forEach((b) => {
      b.onclick = () => { this.leaderTab = b.getAttribute('data-ltab'); this.renderPanel(); };
    });
  }

  _renderSettings(body) {
    const s = SaveManager.get().settings;
    body.innerHTML = `
      <div class="setting-row">
        <div class="setting-inline"><span>🎵 صدای موسیقی</span><strong>${fmtNum(Math.round(s.musicVol * 100))}%</strong></div>
        <input type="range" id="set-music" min="0" max="100" value="${Math.round(s.musicVol * 100)}">
      </div>
      <div class="setting-row">
        <div class="setting-inline"><span>🔊 افکت‌های صوتی</span><strong>${fmtNum(Math.round(s.sfxVol * 100))}%</strong></div>
        <input type="range" id="set-sfx" min="0" max="100" value="${Math.round(s.sfxVol * 100)}">
      </div>
      <div class="setting-row">
        <div class="setting-inline">
          <span>📳 لرزش (Vibration)</span>
          <button class="btn-secondary btn-sm" id="set-vib">${s.vibration ? 'روشن' : 'خاموش'}</button>
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-inline">
          <span>🎨 کیفیت گرافیک</span>
          <button class="btn-secondary btn-sm" id="set-qual">${s.quality === 'high' ? 'بالا' : s.quality === 'med' ? 'متوسط' : 'کم'}</button>
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-inline">
          <span>🌐 زبان / Language</span>
          <button class="btn-secondary btn-sm" id="set-lang">${s.lang === 'fa' ? 'فارسی' : 'English'}</button>
        </div>
      </div>
      <div class="setting-row">
        <div class="setting-inline">
          <span>🔢 ارقام فارسی / English Digits</span>
          <button class="btn-secondary btn-sm" id="set-digits">${s.persianDigits ? 'فارسی (۱۲۳)' : 'انگلیسی (123)'}</button>
        </div>
      </div>
      <button class="btn-primary full" id="btn-rate-us">⭐ امتیاز به بازی در کافه‌بازار</button>
      <div class="tabs-row">
        <button class="tab-btn" id="btn-privacy">حریم خصوصی</button>
        <button class="tab-btn" id="btn-terms">قوانین</button>
        <button class="tab-btn" id="btn-about">درباره ما و پشتیبانی</button>
      </div>
      <button class="btn-reward full" id="btn-reset-save">🗑️ بازنشانی کامل پیشرفت</button>
      <p style="text-align:center;font-size:12px;opacity:0.7">نسخه ${GAME_VERSION} — آفلاین</p>
    `;

    body.querySelector('#set-music').oninput = (e) => {
      s.musicVol = Number(e.target.value) / 100;
      this.game.audio.setSettings(s);
      SaveManager.save();
    };
    body.querySelector('#set-sfx').oninput = (e) => {
      s.sfxVol = Number(e.target.value) / 100;
      this.game.audio.setSettings(s);
      SaveManager.save();
    };
    body.querySelector('#set-vib').onclick = () => { s.vibration = !s.vibration; SaveManager.save(); this.renderPanel(); };
    body.querySelector('#set-qual').onclick = () => {
      const order = ['high', 'med', 'low'];
      s.quality = order[(order.indexOf(s.quality) + 1) % order.length];
      this.game.renderer.setQuality(s.quality);
      SaveManager.save();
      this.renderPanel();
    };
    body.querySelector('#set-lang').onclick = () => { s.lang = s.lang === 'fa' ? 'en' : 'fa'; SaveManager.save(); this.applyLocale(); this.renderPanel(); };
    body.querySelector('#set-digits').onclick = () => { s.persianDigits = !s.persianDigits; SaveManager.save(); this.renderPanel(); this.refreshMenuHUD(); };
    body.querySelector('#btn-rate-us').onclick = () => this.showToast('ممنون از حمایت شما پهلوان! ❤️');
    body.querySelector('#btn-privacy').onclick = () => this.confirmDialog('سیاست حریم خصوصی', 'بازی پهلوان پرتاب به صورت آفلاین ذخیره می‌شود و اطلاعات شخصی شما جمع‌آوری نمی‌شود.');
    body.querySelector('#btn-terms').onclick = () => this.confirmDialog('شرایط استفاده', 'پرداخت‌های درون‌برنامه‌ای از طریق درگاه کافه‌بازار انجام می‌شود. تمامی حقوق محفوظ است.');
    body.querySelector('#btn-about').onclick = () => this.confirmDialog('درباره ما و پشتیبانی', 'تیم بازی‌سازی پهلوان — پشتیبانی: support@pahlevanlaunch.ir');
    body.querySelector('#btn-reset-save').onclick = async () => {
      const ok = await this.confirmDialog('بازنشانی پیشرفت', 'آیا مطمئن هستید؟ تمامی رکوردها و سکه‌ها پاک می‌شوند.');
      if (ok) {
        SaveManager.reset();
        this.closePanel();
        this.showToast('بازی به حالت اولیه برگشت');
      }
    };
  }

  _renderDebug(body) {
    const logs = AnalyticsManager.getRecentLogs();
    body.innerHTML = `
      <div class="p-card"><div class="p-card-info"><h4>Ad Mode: ${DebugOverrides.adMode}</h4></div>
        <button class="btn-secondary btn-sm" id="dbg-ad">تغییر حالت تبلیغ</button></div>
      <div class="p-card"><div class="p-card-info"><h4>Billing Mode: ${DebugOverrides.billingMode}</h4></div>
        <button class="btn-secondary btn-sm" id="dbg-bill">تغییر حالت پرداخت</button></div>
      <div class="tabs-row">
        <button class="btn-primary btn-sm" id="dbg-rich">+1000🪙 / +50💎</button>
        <button class="btn-secondary btn-sm" id="dbg-cd">ریست تایمرها</button>
      </div>
      <div class="setting-row"><strong>آخرین رویدادهای Analytics:</strong>
        <pre style="font-size:10px;direction:ltr;text-align:left;max-height:180px;overflow:auto;margin:4px 0">${logs.map((l) => `${l.ts} ${l.name} ${JSON.stringify(l.params)}`).join('\n')}</pre>
      </div>
    `;
    body.querySelector('#dbg-ad').onclick = () => {
      const m = ['auto', 'force_success', 'force_fail', 'not_ready'];
      DebugOverrides.adMode = m[(m.indexOf(DebugOverrides.adMode) + 1) % m.length];
      this.renderPanel();
    };
    body.querySelector('#dbg-bill').onclick = () => {
      const m = ['auto', 'force_success', 'force_cancel', 'force_fail'];
      DebugOverrides.billingMode = m[(m.indexOf(DebugOverrides.billingMode) + 1) % m.length];
      this.renderPanel();
    };
    body.querySelector('#dbg-rich').onclick = () => {
      const save = SaveManager.get();
      save.darics += 1000; save.gems += 50;
      SaveManager.save();
      this.refreshMenuHUD();
      this.showToast('+1000 Daric & +50 Gem added');
    };
    body.querySelector('#dbg-cd').onclick = () => {
      const save = SaveManager.get();
      save.monetization.lastShopFreeAdTs = 0;
      save.monetization.lastWheelSpinTs = 0;
      save.daily.todayClaimed = false;
      SaveManager.save();
      this.refreshMenuHUD();
      this.showToast('Cooldowns reset');
    };
  }
}
