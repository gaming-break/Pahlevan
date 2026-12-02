// ============================================================================
// ANALYTICS MANAGER
// ============================================================================
import { AnalyticsService } from './native-bridge.js';

const LOG_BUFFER = [];
const MAX_LOGS = 40;

export const AnalyticsManager = {
  track(name, params = {}) {
    const entry = {
      ts: new Date().toLocaleTimeString('en-GB', { hour12: false }),
      name,
      params,
    };
    LOG_BUFFER.unshift(entry);
    if (LOG_BUFFER.length > MAX_LOGS) LOG_BUFFER.pop();
    AnalyticsService.logEvent(name, params);
  },

  getRecentLogs() {
    return LOG_BUFFER;
  },
};
