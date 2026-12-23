/**
 * 開發測試用：模擬學校 App 後端簽發代登憑證，印出可直接開啟的網址
 *   npm run app-token -w server -- 學號 [網站網址]
 * 正式模式不能執行，避免有人拿正式金鑰替任何學號產生登入網址
 */
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { env, isProduction } from '../src/config/env.js';
import { APP_TOKEN_AUDIENCE, APP_TOKEN_ISSUER } from '../src/auth/appToken.js';

const stdNo = process.argv[2];
const baseUrl = process.argv[3] ?? `http://localhost:${env.PORT}`;
if (!stdNo) {
  console.error('用法：npm run app-token -w server -- 學號 [網站網址]');
  process.exit(1);
}
if (isProduction) {
  console.error('正式模式不能產生代登憑證，請由學校 App 後端簽發。');
  process.exit(1);
}
if (!env.APP_SSO_SECRET) {
  console.error('server/.env 尚未設定 APP_SSO_SECRET，App 代登未開放。');
  process.exit(1);
}

const token = jwt.sign({ sub: stdNo }, env.APP_SSO_SECRET, {
  algorithm: 'HS256',
  expiresIn: 60,
  issuer: APP_TOKEN_ISSUER,
  audience: APP_TOKEN_AUDIENCE,
  jwtid: randomUUID(),
});
console.log('60 秒內有效，只能開啟一次：');
console.log(`${baseUrl}/app#token=${token}`);
