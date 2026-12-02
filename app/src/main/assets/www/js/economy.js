// ============================================================================
// ECONOMY, UPGRADES, SKINS, DAILY STREAK, LUCKY WHEEL & LEADERBOARD MANAGER
// ============================================================================
import {
  AB_CONFIG,
  DAILY_REWARDS,
  LUCKY_WHEEL_SLICES,
  SKINS,
  UPGRADES,
} from './config.js';
import { SaveManager } from './save.js';
import { AnalyticsManager } from './analytics.js';

export const OnlineLeaderboard = {
  async fetchTopScores() {
    // Abstracted mock online leaderboard ready for Firebase/REST hookup later
    const save = SaveManager.get();
    const list = [
      { name: 'شیرمرد شیراز', dist: 2480, skin: 'golden_statue', isMe: false },
      { name: 'پریسا_۷۴', dist: 1920, skin: 'rudabeh', isMe: false },
      { name: 'ممد_تختی', dist: 1580, skin: 'rostam', isMe: false },
      { name: 'کورش_کبیر', dist: 1140, skin: 'simorgh_suit', isMe: false },
      { name: 'شما (رکورد من)', dist: save.bestDist, skin: save.selectedSkin, isMe: true },
    ];
    return list.sort((a, b) => b.dist - a.dist);
  },
};

export const EconomyManager = {
  _trialSkinId: null,

  setTrialSkin(skinId) {
    this._trialSkinId = skinId;
  },

  consumeTrialSkin() {
    const id = this._trialSkinId;
    this._trialSkinId = null;
    return id;
  },

  getActiveSkinId() {
    return this._trialSkinId || SaveManager.get().selectedSkin;
  },

  getActiveSkin() {
    const id = this.getActiveSkinId();
    return SKINS.find((s) => s.id === id) || SKINS[0];
  },

  getPhysicsBonuses() {
    const save = SaveManager.get();
    const u = save.upgrades;
    const launchMult = 1 + (u.launchPower - 1) * (AB_CONFIG.LAUNCH_POWER_PER_LVL / AB_CONFIG.BASE_LAUNCH_POWER);
    const bounceMult = 1 + (u.bounciness - 1) * AB_CONFIG.BOUNCINESS_PER_LVL;
    const maxBoosts = AB_CONFIG.BASE_BOOST_CHARGES + Math.floor((u.boostCharges - 1) / AB_CONFIG.BOOST_UPGRADE_STEP_LEVELS);
    const boostMult = 1 + (u.boostCharges - 1) * 0.04;
    const magnetRadius = AB_CONFIG.BASE_MAGNET_RADIUS + (u.coinMagnet - 1) * AB_CONFIG.MAGNET_RADIUS_PER_LVL;
    const comboDuration = AB_CONFIG.BASE_COMBO_DURATION + (u.comboTime - 1) * AB_CONFIG.COMBO_DURATION_PER_LVL;
    const skin = this.getActiveSkin();
    return { launchMult, bounceMult, maxBoosts, boostMult, magnetRadius, comboDuration, skinPerk: skin.perk || {} };
  },

  getUpgradeCost(upgradeId) {
    const save = SaveManager.get();
    const lvl = save.upgrades[upgradeId] || 1;
    const def = UPGRADES.find((u) => u.id === upgradeId);
    if (!def || lvl >= def.maxLevel) return null;
    return Math.round(AB_CONFIG.UPGRADE_BASE_COST * Math.pow(AB_CONFIG.UPGRADE_COST_GROWTH, lvl - 1) / 10) * 10;
  },

  buyUpgrade(upgradeId) {
    const save = SaveManager.get();
    const cost = this.getUpgradeCost(upgradeId);
    if (cost === null) return { ok: false, reason: 'maxed' };
    if (save.darics < cost) return { ok: false, reason: 'no_darics', needed: cost };
    save.darics -= cost;
    save.upgrades[upgradeId] += 1;
    SaveManager.save();
    AnalyticsManager.track('upgrade_bought', { upgradeId, level: save.upgrades[upgradeId], cost });
    return { ok: true, level: save.upgrades[upgradeId] };
  },

  buyOrSelectSkin(skinId) {
    const save = SaveManager.get();
    const skin = SKINS.find((s) => s.id === skinId);
    if (!skin) return { ok: false };
    if (save.unlockedSkins.includes(skinId)) {
      save.selectedSkin = skinId;
      SaveManager.save();
      AnalyticsManager.track('skin_selected', { skinId });
      return { ok: true, action: 'selected' };
    }
    if (skin.costType === 'daric') {
      if (save.darics < skin.cost) return { ok: false, reason: 'no_darics' };
      save.darics -= skin.cost;
    } else if (skin.costType === 'gem') {
      if (save.gems < skin.cost) return { ok: false, reason: 'no_gems' };
      save.gems -= skin.cost;
    }
    save.unlockedSkins.push(skinId);
    save.selectedSkin = skinId;
    SaveManager.save();
    AnalyticsManager.track('skin_unlocked', { skinId, costType: skin.costType, cost: skin.cost });
    return { ok: true, action: 'unlocked' };
  },

  addRunRewards(distMeters, collectedDarics, collectedGems, maxCombo) {
    const save = SaveManager.get();
    const skin = this.getActiveSkin();
    const vipMult = save.monetization.vipPass ? 2 : 1;
    const coinMult = (skin.perk?.coinMult || 1) * vipMult;
    const scoreMult = skin.perk?.scoreMult || 1;
    const effectiveDist = Math.round(distMeters * scoreMult);
    const distBonusDarics = Math.floor((effectiveDist / 10) * AB_CONFIG.DARIC_PER_10M) + Math.floor(maxCombo * 2);
    const totalDarics = Math.round((collectedDarics + distBonusDarics) * coinMult);

    save.darics += totalDarics;
    save.gems += collectedGems;
    save.runs += 1;
    save.totalDist += effectiveDist;
    save.totalCoins += totalDarics;
    save.maxCombo = Math.max(save.maxCombo, maxCombo);

    const isNewRecord = effectiveDist > save.bestDist;
    if (isNewRecord) {
      save.bestDist = effectiveDist;
      const meIdx = save.leaderboardLocal.findIndex((r) => r.name === 'شما');
      if (meIdx >= 0) save.leaderboardLocal[meIdx].dist = effectiveDist;
      else save.leaderboardLocal.push({ name: 'شما', dist: effectiveDist, isBot: false });
      save.leaderboardLocal.sort((a, b) => b.dist - a.dist);
      save.leaderboardLocal = save.leaderboardLocal.slice(0, 10);
    }

    // XP & Level up
    const gainedXp = Math.floor((effectiveDist / 10) * AB_CONFIG.XP_PER_10M) + 15;
    save.xp += gainedXp;
    let leveledUp = false;
    while (save.xp >= this.getXpForNextLevel(save.level)) {
      save.xp -= this.getXpForNextLevel(save.level);
      save.level += 1;
      save.gems += 3;
      leveledUp = true;
    }

    SaveManager.save();
    return { effectiveDist, totalDarics, collectedGems, isNewRecord, gainedXp, leveledUp };
  },

  getXpForNextLevel(level) {
    return Math.round(AB_CONFIG.XP_PER_LEVEL_BASE * Math.pow(1.22, level - 1));
  },

  // Daily Login Streak
  syncDailyLogin() {
    const save = SaveManager.get();
    const today = new Date().toISOString().slice(0, 10);
    if (save.daily.lastLoginDate !== today) {
      const last = new Date(save.daily.lastLoginDate);
      const curr = new Date(today);
      const diffDays = Math.round((curr - last) / 86400000);
      if (diffDays === 1) {
        save.daily.streak = (save.daily.streak % 7) + 1;
      } else {
        save.daily.streak = 1;
        save.daily.claimedDays = [];
      }
      save.daily.lastLoginDate = today;
      save.daily.todayClaimed = false;
      SaveManager.save();
    }
    // VIP daily gems
    if (save.monetization.vipPass && save.monetization.lastVipClaimDate !== today) {
      save.monetization.lastVipClaimDate = today;
      save.gems += 15;
      SaveManager.save();
    }
  },

  canClaimDaily() {
    return !SaveManager.get().daily.todayClaimed;
  },

  claimDailyReward() {
    const save = SaveManager.get();
    if (save.daily.todayClaimed) return null;
    const idx = Math.max(0, Math.min(6, (save.daily.streak || 1) - 1));
    const reward = DAILY_REWARDS[idx];
    if (reward.type === 'daric') save.darics += reward.amount;
    else if (reward.type === 'gem') save.gems += reward.amount;
    else if (reward.type === 'mega') {
      save.darics += reward.darics;
      save.gems += reward.gems;
    }
    save.daily.todayClaimed = true;
    if (!save.daily.claimedDays.includes(idx + 1)) save.daily.claimedDays.push(idx + 1);
    SaveManager.save();
    AnalyticsManager.track('daily_reward_claimed', { day: idx + 1 });
    return reward;
  },

  // Lucky Wheel
  getWheelCooldownRemainingSec() {
    const last = SaveManager.get().monetization.lastWheelSpinTs || 0;
    const elapsed = Math.floor((Date.now() - last) / 1000);
    return Math.max(0, AB_CONFIG.LUCKY_WHEEL_COOLDOWN_SECONDS - elapsed);
  },

  spinWheel(isFreeAdSpin = false) {
    const save = SaveManager.get();
    if (!isFreeAdSpin && this.getWheelCooldownRemainingSec() > 0) return null;

    const totalWeight = LUCKY_WHEEL_SLICES.reduce((acc, s) => acc + s.weight, 0);
    let r = Math.random() * totalWeight;
    let chosenIdx = 0;
    for (let i = 0; i < LUCKY_WHEEL_SLICES.length; i++) {
      r -= LUCKY_WHEEL_SLICES[i].weight;
      if (r <= 0) { chosenIdx = i; break; }
    }
    const slice = LUCKY_WHEEL_SLICES[chosenIdx];
    if (slice.type === 'daric') save.darics += slice.amount;
    else save.gems += slice.amount;
    if (!isFreeAdSpin) save.monetization.lastWheelSpinTs = Date.now();
    SaveManager.save();
    AnalyticsManager.track('lucky_wheel_spun', { sliceId: slice.id, viaAd: isFreeAdSpin });
    return { index: chosenIdx, slice };
  },
};
