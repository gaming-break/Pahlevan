// ============================================================================
// SHOP, MONETIZATION, OFFERS & AD PACING MANAGER
// ============================================================================
import { AB_CONFIG, DARIC_PACKS, IAP_PRODUCTS } from './config.js';
import { AdService, BillingService } from './native-bridge.js';
import { SaveManager } from './save.js';
import { AnalyticsManager } from './analytics.js';

export const ShopManager = {
  _flashSaleShownThisSession: false,
  _flashSaleEndTs: 0,

  isAdsRemoved() {
    const m = SaveManager.get().monetization;
    return m.removeAds || (m.noAdsUntilTs > Date.now());
  },

  onRunCompleted() {
    const save = SaveManager.get();
    save.monetization.runsSinceInterstitial = (save.monetization.runsSinceInterstitial || 0) + 1;
    SaveManager.save();
  },

  shouldShowInterstitial() {
    const save = SaveManager.get();
    const m = save.monetization;
    if (this.isAdsRemoved()) return false;
    const now = Date.now();
    // Never during first 3 minutes of new user
    if ((now - save.firstSeenTs) < AB_CONFIG.NEW_USER_GRACE_SECONDS * 1000) return false;
    // Never right after a purchase (24h grace)
    if (m.lastPurchaseTs && (now - m.lastPurchaseTs) < 86400000) return false;
    // Minimum 90s gap between interstitials
    if (m.lastInterstitialTs && (now - m.lastInterstitialTs) < AB_CONFIG.INTERSTITIAL_MIN_GAP_SECONDS * 1000) return false;
    // At most every N completed runs
    if ((m.runsSinceInterstitial || 0) < AB_CONFIG.INTERSTITIAL_EVERY_N_RUNS) return false;
    return AdService.isReady();
  },

  async triggerInterstitialIfDue() {
    if (!this.shouldShowInterstitial()) return false;
    const res = await AdService.showInterstitial('run_end');
    if (res.ok && res.shown !== false) {
      const save = SaveManager.get();
      save.monetization.lastInterstitialTs = Date.now();
      save.monetization.runsSinceInterstitial = 0;
      SaveManager.save();
      AnalyticsManager.track('ad_interstitial_shown', { placement: 'run_end' });
      return true;
    }
    return false;
  },

  getShopFreeAdRemainingSec() {
    const last = SaveManager.get().monetization.lastShopFreeAdTs || 0;
    const elapsed = Math.floor((Date.now() - last) / 1000);
    return Math.max(0, AB_CONFIG.SHOP_FREE_AD_COOLDOWN_SECONDS - elapsed);
  },

  async claimFreeShopAdReward() {
    if (this.getShopFreeAdRemainingSec() > 0) return { ok: false, reason: 'cooldown' };
    const res = await AdService.showRewarded('shop_free_gift');
    if (!res.ok || !res.rewarded) return { ok: false, reason: res.reason || 'failed' };
    const save = SaveManager.get();
    save.gems += AB_CONFIG.SHOP_FREE_GEMS;
    save.darics += AB_CONFIG.SHOP_FREE_DARICS;
    save.monetization.lastShopFreeAdTs = Date.now();
    SaveManager.save();
    AnalyticsManager.track('rewarded_ad_completed', { placement: 'shop_free_gift' });
    return { ok: true, gems: AB_CONFIG.SHOP_FREE_GEMS, darics: AB_CONFIG.SHOP_FREE_DARICS };
  },

  async buyIap(productId) {
    const product = IAP_PRODUCTS.find((p) => p.id === productId);
    if (!product) return { ok: false, error: 'unknown_product' };
    const save = SaveManager.get();
    if (!product.consumable) {
      if (productId === 'remove_ads' && save.monetization.removeAds) return { ok: false, error: 'already_owned' };
      if (productId === 'starter_pack' && save.monetization.starterBought) return { ok: false, error: 'already_owned' };
      if (productId === 'vip_pass' && save.monetization.vipPass) return { ok: false, error: 'already_owned' };
    }

    AnalyticsManager.track('iap_initiated', { productId, priceToman: product.priceToman });
    const res = await BillingService.purchase(productId);
    if (!res.ok) {
      AnalyticsManager.track(res.canceled ? 'iap_canceled' : 'iap_failed', { productId });
      return res;
    }

    if (product.consumable) {
      await BillingService.consume(productId, res.token);
    }
    this._grantProduct(product);
    AnalyticsManager.track('iap_completed', { productId, priceToman: product.priceToman });
    return { ok: true, product };
  },

  _grantProduct(product) {
    const save = SaveManager.get();
    const isFirstGemPack = product.type === 'gem_pack' && !save.monetization.firstPurchaseUsed;
    const mult = isFirstGemPack ? AB_CONFIG.FIRST_PURCHASE_MULTIPLIER : 1;

    if (product.gems) save.gems += (product.gems * mult) + (product.bonus || 0);
    if (product.darics) save.darics += product.darics;
    if (product.skinId && !save.unlockedSkins.includes(product.skinId)) {
      save.unlockedSkins.push(product.skinId);
      save.selectedSkin = product.skinId;
    }
    if (product.type === 'gem_pack') save.monetization.firstPurchaseUsed = true;
    if (product.type === 'remove_ads') save.monetization.removeAds = true;
    if (product.type === 'starter_pack') {
      save.monetization.starterBought = true;
      save.monetization.noAdsUntilTs = Math.max(save.monetization.noAdsUntilTs, Date.now() + product.noAdsHours * 3600000);
    }
    if (product.type === 'vip_pass') {
      save.monetization.vipPass = true;
      save.monetization.removeAds = true;
    }
    save.monetization.lastPurchaseTs = Date.now();
    SaveManager.save();
  },

  buyDaricPack(packId) {
    const pack = DARIC_PACKS.find((p) => p.id === packId);
    if (!pack) return { ok: false };
    const save = SaveManager.get();
    if (save.gems < pack.gemCost) return { ok: false, reason: 'no_gems' };
    save.gems -= pack.gemCost;
    save.darics += pack.darics;
    SaveManager.save();
    AnalyticsManager.track('daric_pack_bought', { packId, gemCost: pack.gemCost });
    return { ok: true, pack };
  },

  async restorePurchases() {
    const res = await BillingService.restore();
    if (!res.ok) return { ok: false };
    const restored = res.restoredIds || [];
    let count = 0;
    for (const id of restored) {
      const p = IAP_PRODUCTS.find((item) => item.id === id);
      if (p) {
        this._grantProduct(p);
        count++;
      }
    }
    AnalyticsManager.track('iap_restored', { count });
    return { ok: true, count };
  },

  getCurrentSeasonalEvent() {
    const month = new Date().getMonth() + 1;
    if (month === 12 || month === 1) {
      return { id: 'yalda', titleFa: 'جشنواره شب یلدا 🍉', descFa: '۲ برابر جایزه روی بسته جم!', color: '#E83F5B' };
    }
    if (month === 3 || month === 4) {
      return { id: 'nowruz', titleFa: 'عیدانه نوروزی 🌸', descFa: 'پیشنهاد ویژه بهاری پهلوان!', color: '#1FB5A8' };
    }
    return { id: 'mehregan', titleFa: 'جشنواره مهرگان ☀️', descFa: 'تخفیف طلایی تخت جمشید!', color: '#F2B134' };
  },

  shouldOfferFlashSale() {
    const save = SaveManager.get();
    if (this._flashSaleShownThisSession || save.monetization.starterBought || save.runs < 2) return false;
    this._flashSaleShownThisSession = true;
    this._flashSaleEndTs = Date.now() + AB_CONFIG.FLASH_SALE_DURATION_SECONDS * 1000;
    return true;
  },
};
