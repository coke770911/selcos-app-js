import { Client } from 'ldapts';
import { env } from '../config/env.js';
import { logger } from '../logger.js';
import { unavailableError } from '../errors.js';

/** @typedef {(account: string, password: string) => Promise<boolean>} LdapAuthenticate */

/**
 * AD 驗證（舊系統 login_check）：以 帳號@網域 bind，成功即通過。
 * 帳密錯誤回 false；連不到 AD 等其他錯誤丟 503，不當成密碼錯誤
 * @type {LdapAuthenticate}
 */
export const ldapAuthenticate = async (account, password) => {
  // 空密碼會變成匿名 bind 而「成功」，必須先擋掉
  if (!account || !password) return false;

  const client = new Client({ url: env.LDAP_URL, timeout: 5000, connectTimeout: 5000 });
  try {
    await client.bind(`${account}@${env.LDAP_DOMAIN}`, password);
    return true;
  } catch (err) {
    // 帳密錯誤（帳號不存在也是同一個錯誤）是正常情況
    if (err instanceof Error && err.name === 'InvalidCredentialsError') return false;
    logger.warn({ err, account }, 'LDAP bind error');
    throw unavailableError();
  } finally {
    await client.unbind().catch(() => undefined);
  }
};
