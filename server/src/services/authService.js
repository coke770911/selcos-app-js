import { ERROR_CODES, SELCOS_MODE_NAME } from '@selcos/shared';
import { AppError } from '../errors.js';
import { parseLoginAccount } from '../auth/account.js';

import { buildSelectionContext } from './selectionContext.js';

/**
 * @import { LoginRequest, LoginResponse, MeResponse, SelcosMode } from '@selcos/shared'
 * @import { ParsedAccount } from '../auth/account.js'
 * @import { AppTokenService } from '../auth/appToken.js'
 * @import { CaptchaService } from '../auth/captcha.js'
 * @import { LdapAuthenticate } from '../auth/ldap.js'
 * @import { SessionClaims, TokenService } from '../auth/token.js'
 * @import { SessionService } from '../auth/session.js'
 * @import { AuthRepository } from '../db/repositories/authRepository.js'
 * @import { SelectionContextRepository } from '../db/repositories/selectionContextRepository.js'
 * @import { SelectionContextStore } from './selectionContext.js'
 */

/**
 * @typedef {object} AuthServiceDeps
 * @property {CaptchaService} captcha
 * @property {LdapAuthenticate} ldap
 * @property {AuthRepository} repo
 * @property {SelectionContextRepository} contextRepo
 * @property {SelectionContextStore} contexts
 * @property {SessionService} sessions
 * @property {TokenService} tokens
 * @property {string[]} adminAccounts
 * @property {number} ttlSeconds
 * @property {number} [minFailMs] 帳密錯誤回應的最短時間，預設 LOGIN_FAIL_MIN_MS（測試設 0）
 * @property {AppTokenService} [appTokens] 學校手機 App 代登；未設定金鑰時為 undefined（不開放）
 */

/**
 * 帳密錯誤的回應至少等這麼久：格式錯誤的帳號不會呼叫 AD、立刻失敗，
 * 不拉齊時間就能從回應快慢猜出帳號格式是否有效（帳號列舉）
 */
export const LOGIN_FAIL_MIN_MS = 1000;

/**
 * @typedef {object} ClientInfo
 * @property {string} ip
 * @property {string} browser
 */

/**
 * sss_type → 選課模式（舊系統預設為加退選）
 * @param {unknown} sssType
 * @returns {SelcosMode}
 */
function toMode(sssType) {
  const t = String(sssType);
  return t === '1' || t === '3' ? t : '2';
}

const loginFailed = () => new AppError(401, ERROR_CODES.LOGIN_FAILED, '帳號密碼有誤！');

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** @param {AuthServiceDeps} deps */
export function createAuthService(deps) {
  const minFailMs = deps.minFailMs ?? LOGIN_FAIL_MIN_MS;

  /**
   * 帳號不存在、格式錯誤、密碼錯誤一律同訊息、同狀態碼，並拉齊回應時間
   * @param {number} startedAt
   * @returns {Promise<AppError>}
   */
  const failLogin = async (startedAt) => {
    const remaining = minFailMs - (Date.now() - startedAt);
    if (remaining > 0) await sleep(remaining);
    return loginFailed();
  };

  /**
   * 身分確認後（AD 帳密或 App 憑證）共用：檢查在學、開放時段與選課資格，寫登入紀錄並簽發 token
   * @param {ParsedAccount} account
   * @param {string} logAdmin 登入紀錄的 log_admin：user、管理員帳號，App 代登為 app
   * @param {ClientInfo} client
   * @returns {Promise<LoginResponse>}
   */
  const startSession = async (account, logAdmin, client) => {
    const isAdmin = account.adminId !== undefined;

    const student = await deps.repo.findStudent(account.stdNo);
    if (!student) {
      throw new AppError(403, ERROR_CODES.NOT_ENROLLED, '找不到您的在學資料，請確認是否在學！');
    }

    // 管理員代登不受開放時段限制，方便測試流程（取代舊系統寫死的 $isAdmin = 1）
    const setting = await deps.repo.findSetting(isAdmin);
    if (!setting) throw new AppError(403, ERROR_CODES.SYSTEM_CLOSED, '選課系統目前尚未開放。');

    const mode = toMode(setting.sss_type);

    // 年級／延修／轉學生開放條件、問卷、修課資料、學分上下限（舊系統 process.php 後半段）
    const built = await buildSelectionContext({
      repo: deps.contextRepo,
      student,
      setting,
      mode,
      isAdmin,
    });
    if (!built.ok) throw new AppError(403, ERROR_CODES.NOT_ELIGIBLE, built.message);
    const { context } = built;

    /** @type {MeResponse} */
    const me = {
      expiresAt: new Date(Date.now() + deps.ttlSeconds * 1000).toISOString(),
      user: {
        stdNo: student.std_no.trim(),
        name: student.chi_name.trim(),
        deptNo: student.dept_no.trim(),
        deptName: student.dept_name_s.trim(),
        typeNo: String(student.type_no).trim(),
        degree: Number(student.degree),
        role: isAdmin ? 'admin' : 'user',
        adminId: account.adminId,
        currentDegree: context.currentDegree,
      },
      env: { mode, modeName: SELCOS_MODE_NAME[mode], smtr: context.smtr },
      credit: context.credit,
    };

    // 先寫登入紀錄，成功後才登記 token，避免寫入失敗時留下沒有 token 的登入
    await deps.repo.insertLoginLog({
      smtr: me.env.smtr,
      stdNo: me.user.stdNo,
      type: 'i',
      ip: client.ip,
      browser: client.browser,
      admin: logAdmin,
    });

    await deps.contexts.save(context, deps.ttlSeconds);
    const jti = await deps.sessions.start(me.user.stdNo, me, deps.ttlSeconds);
    /** @type {SessionClaims} */
    const claims = {
      sub: me.user.stdNo,
      jti,
      role: me.user.role,
      adminId: account.adminId,
      smtr: me.env.smtr,
      mode,
    };
    const { token } = deps.tokens.sign(claims);

    return { token, ...me };
  };

  return {
    /**
     * @param {LoginRequest} req
     * @param {ClientInfo} client
     * @returns {Promise<LoginResponse>}
     */
    async login(req, client) {
      if (!(await deps.captcha.verify(req.captchaId, req.captcha))) {
        throw new AppError(400, ERROR_CODES.CAPTCHA_INVALID, '驗證碼錯誤！');
      }

      const startedAt = Date.now();
      const account = parseLoginAccount(req.account, deps.adminAccounts);
      if (!account) throw await failLogin(startedAt);
      if (!(await deps.ldap(account.ldapAccount, req.password))) throw await failLogin(startedAt);
      return startSession(account, account.adminId ?? 'user', client);
    },

    /**
     * 學校手機 App 代登：學生已在 App 登入，App 後端簽發一次性憑證，不用再輸入帳密與驗證碼。
     * 只能登入學生本人，不支援管理員代登
     * @param {string} token
     * @param {ClientInfo} client
     * @returns {Promise<LoginResponse>}
     */
    async appLogin(token, client) {
      if (!deps.appTokens) {
        throw new AppError(404, ERROR_CODES.APP_LOGIN_DISABLED, '選課系統未開放 App 登入。');
      }
      const stdNo = await deps.appTokens.consume(token);
      if (!stdNo) {
        throw new AppError(
          401,
          ERROR_CODES.APP_TOKEN_INVALID,
          'App 登入憑證無效或已過期，請回到 App 重新開啟選課。',
        );
      }
      return startSession({ stdNo, ldapAccount: stdNo }, 'app', client);
    },

    /**
     * @param {SessionClaims} claims
     * @param {ClientInfo} client
     * @returns {Promise<void>}
     */
    async logout(claims, client) {
      await deps.sessions.end(claims.sub, claims.jti);
      await deps.repo.insertLoginLog({
        smtr: claims.smtr,
        stdNo: claims.sub,
        type: 'f',
        ip: client.ip,
        browser: client.browser,
        admin: claims.adminId ?? 'user',
      });
    },
  };
}

/** @typedef {ReturnType<typeof createAuthService>} AuthService */
