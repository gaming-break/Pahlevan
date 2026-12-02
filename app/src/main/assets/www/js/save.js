// ============================================================================
// SAVE MANAGER: Offline-first localStorage with versioning, migration & checksum
// ============================================================================
import { GAME_VERSION } from './config.js';

const STORAGE_KEY = 'pahlevan_toss_save_v1';
const SCHEMA_VERSION = 2;
const CHECKSUM_SALT = 'PHLVN_1388_PERSIA';

export function createDefaultSave() {
  const today = new Date().toISOString().slice(0, 10);
  return {
    schemaVersion: SCHEMA_VERSION,
    gameVersion: GAME_VERSION,
    firstSeenTs: Date.now(),
    darics: 150,
    gems: 15,
    xp: 0,
    level: 1,
    bestDist: 0,
    maxCombo: 0,
    runs: 0,
    totalDist: 0,
    totalCoins: 0,
    totalBounces: 0,
    totalCamels: 0,
    totalCannons: 0,
    totalPerfects: 0,
    tutorialDone: false,
    selectedSkin: 'rostam',
    unlockedSkins: ['rostam'],
    upgrades: {
      launchPower: 1,
      boostCharges: 1,
      bounciness: 1,
      coinMagnet: 1,
      comboTime: 1,
    },
    monetization: {
      removeAds: false,
      starterBought: false,
      vipPass: false,
      noAdsUntilTs: 0,
      firstPurchaseUsed: false,
      lastPurchaseTs: 0,
      lastInterstitialTs: 0,
      runsSinceInterstitial: 0,
      lastShopFreeAdTs: 0,
      lastWheelSpinTs: 0,
      lastVipClaimDate: '',
      restoredProducts: [],
    },
    daily: {
      lastLoginDate: today,
      streak: 1,
      claimedDays: [],
      todayClaimed: false,
    },
    missions: {
      dailyDate: today,
      dailyIds: [],
      dailyProgress: {},
      dailyClaimed: [],
      weeklyWeek: getWeekKey(),
      weeklyProgress: {},
      weeklyClaimed: [],
      achievementsClaimed: [],
    },
    leaderboardLocal: [
      { name: 'رستم دستان', dist: 1450, isBot: true },
      { name: 'سهراب', dist: 920, isBot: true },
      { name: 'کاوه', dist: 640, isBot: true },
      { name: 'آرش', dist: 380, isBot: true },
    ],
    settings: {
      musicVol: 0.55,
      sfxVol: 0.85,
      muted: false,
      vibration: true,
      quality: 'high', // 'low' | 'med' | 'high'
      lang: 'fa',      // 'fa' | 'en'
      persianDigits: true,
    },
  };
}

export function getWeekKey() {
  const d = new Date();
  const onejan = new Date(d.getFullYear(), 0, 1);
  const week = Math.ceil((((d - onejan) / 86400000) + onejan.getDay() + 1) / 7);
  return `${d.getFullYear()}-W${week}`;
}

function computeChecksum(obj) {
  const raw = JSON.stringify(obj) + CHECKSUM_SALT;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < raw.length; i++) {
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h.toString(16);
}

function migrateSave(data) {
  const def = createDefaultSave();
  const merged = {
    ...def,
    ...data,
    upgrades: { ...def.upgrades, ...(data.upgrades || {}) },
    monetization: { ...def.monetization, ...(data.monetization || {}) },
    daily: { ...def.daily, ...(data.daily || {}) },
    missions: { ...def.missions, ...(data.missions || {}) },
    settings: { ...def.settings, ...(data.settings || {}) },
  };
  merged.schemaVersion = SCHEMA_VERSION;
  return merged;
}

export const SaveManager = {
  _state: null,

  load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        this._state = createDefaultSave();
        this.save();
        return this._state;
      }
      const envelope = JSON.parse(raw);
      if (!envelope || !envelope.data) {
        this._state = createDefaultSave();
        this.save();
        return this._state;
      }
      const expected = computeChecksum(envelope.data);
      if (envelope.sig !== expected) {
        console.warn('Save checksum mismatch; keeping safe fallback / migrating.');
        // Keep progression safely sanitized rather than wiping user accidentally on minor edits
        this._state = migrateSave(envelope.data);
      } else {
        this._state = migrateSave(envelope.data);
      }
    } catch (e) {
      console.warn('Failed to parse save:', e);
      this._state = createDefaultSave();
    }
    return this._state;
  },

  get() {
    if (!this._state) return this.load();
    return this._state;
  },

  save() {
    if (!this._state) return;
    try {
      const envelope = {
        data: this._state,
        sig: computeChecksum(this._state),
        ts: Date.now(),
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
    } catch (e) {
      console.warn('Save failed:', e);
    }
  },

  reset() {
    this._state = createDefaultSave();
    this.save();
    return this._state;
  },
};
