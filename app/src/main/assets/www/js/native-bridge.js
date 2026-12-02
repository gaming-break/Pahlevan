// ============================================================================
// NATIVE BRIDGE ABSTRACTION
// Compatible with Android WebView JavascriptInterface & Capacitor wrappers.
// Uses realistic MOCK implementations when running in browser or pre-SDK setup.
// ============================================================================

const PENDING_CALLBACKS = new Map();
let cbCounter = 1;

// Global resolver invoked by Android Kotlin side: window.__nativeResolve(id, json)
window.__nativeResolve = (callbackId, payload) => {
  const resolver = PENDING_CALLBACKS.get(callbackId);
  if (resolver) {
    PENDING_CALLBACKS.delete(callbackId);
    try {
      const parsed = typeof payload === 'string' ? JSON.parse(payload) : payload;
      resolver(parsed);
    } catch {
      resolver({ ok: false, error: 'invalid_payload' });
    }
  }
};

export const DebugOverrides = {
  adMode: 'auto',       // 'auto' | 'force_success' | 'force_fail' | 'not_ready'
  billingMode: 'auto',  // 'auto' | 'force_success' | 'force_cancel' | 'force_fail'
};

function hasAndroidBridge() {
  return typeof window.AndroidNativeBridge === 'object' && window.AndroidNativeBridge !== null;
}

function callNativeAsync(methodName, arg1, arg2) {
  return new Promise((resolve) => {
    const id = `cb_${cbCounter++}`;
    PENDING_CALLBACKS.set(id, resolve);
    try {
      if (arg2 !== undefined) {
        window.AndroidNativeBridge[methodName](arg1, arg2, id);
      } else if (arg1 !== undefined) {
        window.AndroidNativeBridge[methodName](arg1, id);
      } else {
        window.AndroidNativeBridge[methodName](id);
      }
    } catch (e) {
      PENDING_CALLBACKS.delete(id);
      resolve({ ok: false, error: String(e) });
    }
  });
}

// ----------------------------------------------------------------------------
// 1. AdService (Tapsell / Adivery / Yektanet bridge interface)
// ----------------------------------------------------------------------------
export const AdService = {
  _ready: true,
  isReady() {
    if (DebugOverrides.adMode === 'not_ready') return false;
    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.isAdReady === 'function') {
      return window.AndroidNativeBridge.isAdReady();
    }
    return this._ready;
  },

  async showRewarded(placement) {
    if (DebugOverrides.adMode === 'not_ready') {
      return { ok: false, rewarded: false, reason: 'not_ready' };
    }
    if (DebugOverrides.adMode === 'force_fail') {
      return { ok: false, rewarded: false, reason: 'debug_forced_fail' };
    }
    if (DebugOverrides.adMode === 'force_success') {
      return { ok: true, rewarded: true, placement };
    }

    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.showRewardedAd === 'function') {
      return await callNativeAsync('showRewardedAd', placement);
    }

    // Mock web/offline rewarded ad simulation overlay hook
    if (typeof window.__showMockAdOverlay === 'function') {
      return await window.__showMockAdOverlay('rewarded', placement);
    }
    return { ok: true, rewarded: true, placement };
  },

  async showInterstitial(placement = 'run_end') {
    if (DebugOverrides.adMode === 'not_ready' || DebugOverrides.adMode === 'force_fail') {
      return { ok: false, shown: false };
    }
    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.showInterstitialAd === 'function') {
      return await callNativeAsync('showInterstitialAd', placement);
    }
    if (typeof window.__showMockAdOverlay === 'function') {
      return await window.__showMockAdOverlay('interstitial', placement);
    }
    return { ok: true, shown: true };
  },
};

// ----------------------------------------------------------------------------
// 2. BillingService (Cafe Bazaar Poolakey bridge interface)
// ----------------------------------------------------------------------------
export const BillingService = {
  async purchase(productId) {
    if (DebugOverrides.billingMode === 'force_cancel') {
      return { ok: false, canceled: true, productId };
    }
    if (DebugOverrides.billingMode === 'force_fail') {
      return { ok: false, canceled: false, error: 'debug_billing_error', productId };
    }
    if (DebugOverrides.billingMode === 'force_success') {
      return { ok: true, productId, token: `dbg_${Date.now()}` };
    }

    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.purchaseProduct === 'function') {
      return await callNativeAsync('purchaseProduct', productId);
    }

    // Mock Bazaar payment sheet simulation
    return { ok: true, productId, token: `mock_bazaar_${Date.now()}`, mocked: true };
  },

  async consume(productId, purchaseToken) {
    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.consumeProduct === 'function') {
      return await callNativeAsync('consumeProduct', productId, purchaseToken || '');
    }
    return { ok: true, consumed: true };
  },

  async restore() {
    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.restorePurchases === 'function') {
      return await callNativeAsync('restorePurchases');
    }
    return { ok: true, restoredIds: [] };
  },
};

// ----------------------------------------------------------------------------
// 3. AnalyticsService
// ----------------------------------------------------------------------------
export const AnalyticsService = {
  logEvent(name, params = {}) {
    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.logAnalyticsEvent === 'function') {
      try {
        window.AndroidNativeBridge.logAnalyticsEvent(name, JSON.stringify(params));
      } catch {
        // ignore bridge failure
      }
    }
  },
};

// ----------------------------------------------------------------------------
// 4. Haptics & Share
// ----------------------------------------------------------------------------
export const DeviceBridge = {
  vibrate(ms = 18) {
    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.vibrate === 'function') {
      try { window.AndroidNativeBridge.vibrate(ms); return; } catch {}
    }
    if (navigator.vibrate) {
      try { navigator.vibrate(ms); } catch {}
    }
  },
  shareText(text) {
    if (hasAndroidBridge() && typeof window.AndroidNativeBridge.shareScore === 'function') {
      try { window.AndroidNativeBridge.shareScore(text); return true; } catch {}
    }
    if (navigator.share) {
      navigator.share({ text }).catch(() => {});
      return true;
    }
    return false;
  },
};

// Expose unified window.NativeBridge for external Capacitor / WebView wrappers
window.NativeBridge = {
  AdService,
  BillingService,
  AnalyticsService,
  DeviceBridge,
  DebugOverrides,
};
