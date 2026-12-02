// ============================================================================
// MISSIONS & ACHIEVEMENTS MANAGER (3 Daily + Weekly + 22 Achievements)
// ============================================================================
import { ACHIEVEMENTS, DAILY_MISSION_POOL, WEEKLY_MISSIONS } from './config.js';
import { getWeekKey, SaveManager } from './save.js';
import { AnalyticsManager } from './analytics.js';

export const MissionManager = {
  ensureDailyAndWeekly() {
    const save = SaveManager.get();
    const today = new Date().toISOString().slice(0, 10);
    if (save.missions.dailyDate !== today || save.missions.dailyIds.length === 0) {
      save.missions.dailyDate = today;
      const shuffled = [...DAILY_MISSION_POOL].sort(() => Math.random() - 0.5);
      save.missions.dailyIds = shuffled.slice(0, 3).map((m) => m.id);
      save.missions.dailyProgress = {};
      save.missions.dailyClaimed = [];
    }
    const wk = getWeekKey();
    if (save.missions.weeklyWeek !== wk) {
      save.missions.weeklyWeek = wk;
      save.missions.weeklyProgress = {};
      save.missions.weeklyClaimed = [];
    }
    SaveManager.save();
  },

  recordRunStats({ dist, coins, bounces, boosts, perfects, camels, cannons }) {
    this.ensureDailyAndWeekly();
    const save = SaveManager.get();
    save.totalBounces += bounces;
    save.totalCamels += camels;
    save.totalCannons += cannons;
    save.totalPerfects += perfects;

    const deltas = {
      totalDist: dist,
      coins,
      bounces,
      boosts,
      perfects,
      runs: 1,
      camels,
    };

    for (const [k, v] of Object.entries(deltas)) {
      save.missions.dailyProgress[k] = (save.missions.dailyProgress[k] || 0) + v;
      save.missions.weeklyProgress[k] = (save.missions.weeklyProgress[k] || 0) + v;
    }
    SaveManager.save();
  },

  getDailyMissions() {
    this.ensureDailyAndWeekly();
    const save = SaveManager.get();
    return save.missions.dailyIds.map((id) => {
      const def = DAILY_MISSION_POOL.find((m) => m.id === id) || DAILY_MISSION_POOL[0];
      const prog = Math.min(def.target, save.missions.dailyProgress[def.metric] || 0);
      const claimed = save.missions.dailyClaimed.includes(id);
      return { ...def, progress: prog, claimed, ready: prog >= def.target && !claimed };
    });
  },

  getWeeklyMissions() {
    this.ensureDailyAndWeekly();
    const save = SaveManager.get();
    return WEEKLY_MISSIONS.map((def) => {
      const prog = Math.min(def.target, save.missions.weeklyProgress[def.metric] || 0);
      const claimed = save.missions.weeklyClaimed.includes(def.id);
      return { ...def, progress: prog, claimed, ready: prog >= def.target && !claimed };
    });
  },

  getAchievements() {
    const save = SaveManager.get();
    const totalUpgrades = Object.values(save.upgrades).reduce((a, b) => a + b, 0) - 5;
    const values = {
      runs: save.runs,
      bestDist: save.bestDist,
      maxCombo: save.maxCombo,
      totalCoins: save.totalCoins,
      totalBounces: save.totalBounces,
      totalCamels: save.totalCamels,
      totalCannons: save.totalCannons,
      totalPerfects: save.totalPerfects,
      skinsOwned: save.unlockedSkins.length,
      totalUpgrades,
    };
    return ACHIEVEMENTS.map((def) => {
      const prog = Math.min(def.target, values[def.metric] || 0);
      const claimed = save.missions.achievementsClaimed.includes(def.id);
      return { ...def, progress: prog, claimed, ready: prog >= def.target && !claimed };
    });
  },

  hasClaimableAny() {
    return (
      this.getDailyMissions().some((m) => m.ready) ||
      this.getWeeklyMissions().some((m) => m.ready) ||
      this.getAchievements().some((a) => a.ready)
    );
  },

  claim(scope, id) {
    const save = SaveManager.get();
    let list;
    let claimedArr;
    if (scope === 'daily') {
      list = this.getDailyMissions();
      claimedArr = save.missions.dailyClaimed;
    } else if (scope === 'weekly') {
      list = this.getWeeklyMissions();
      claimedArr = save.missions.weeklyClaimed;
    } else {
      list = this.getAchievements();
      claimedArr = save.missions.achievementsClaimed;
    }
    const item = list.find((i) => i.id === id);
    if (!item || !item.ready) return null;
    claimedArr.push(id);
    if (item.rewardType === 'daric') save.darics += item.reward;
    else save.gems += item.reward;
    SaveManager.save();
    AnalyticsManager.track('mission_claimed', { scope, id, rewardType: item.rewardType, reward: item.reward });
    return item;
  },
};
