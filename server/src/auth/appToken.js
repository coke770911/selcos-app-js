import jwt from 'jsonwebtoken';

/** @import { CacheStore } from '../cache/CacheStore.js' */

/** App 後端簽發憑證時的 iss／aud，見 docs/app-login.md */
export const APP_TOKEN_ISSUER = 'aeust-app';
export const APP_TOKEN_AUDIENCE = 'selcos';
/** 憑證最長有效時間（exp - iat）：只用來開啟選課頁，過長代表網址外流時風險變大 */
export const APP_TOKEN_MAX_AGE_SECONDS = 120;
/** App 與選課伺服器的時鐘誤差容忍 */
const CLOCK_TOLERANCE_SECONDS = 30;

/**
 * @typedef {object} AppTokenService
 * @property {(token: string) => Promise<string | null>} consume
 *   驗證簽章、期限並登記已使用；成功回傳學號，無效、過期或已用過回傳 null
 */

/** @param {string} key */
const usedKey = (key) => `app-sso:${key}`;

/**
 * @param {string} secret 與 App 後端共用的 HS256 金鑰
 * @param {CacheStore} cache 記錄已用過的 jti（負載平衡下多台共用）
 * @returns {AppTokenService}
 */
export function createAppTokenService(secret, cache) {
  return {
    async consume(token) {
      /** @type {unknown} */
      let payload;
      try {
        payload = jwt.verify(token, secret, {
          algorithms: ['HS256'],
          issuer: APP_TOKEN_ISSUER,
          audience: APP_TOKEN_AUDIENCE,
          clockTolerance: CLOCK_TOLERANCE_SECONDS,
        });
      } catch {
        return null;
      }
      if (typeof payload !== 'object' || payload === null) return null;

      const { sub, jti, iat, exp } = /** @type {Record<string, unknown>} */ (payload);
      if (typeof sub !== 'string' || !/^[A-Za-z0-9]{1,20}$/.test(sub)) return null;
      if (typeof jti !== 'string' || jti.length < 8 || jti.length > 64) return null;
      if (typeof iat !== 'number' || typeof exp !== 'number') return null;
      if (exp - iat > APP_TOKEN_MAX_AGE_SECONDS) return null;

      // 一次性：同一張憑證第二次使用（網址被轉貼、重新整理）一律拒絕
      const ttl = APP_TOKEN_MAX_AGE_SECONDS + CLOCK_TOLERANCE_SECONDS;
      if (!(await cache.add(usedKey(jti), 1, ttl))) return null;
      return sub.toUpperCase();
    },
  };
}
