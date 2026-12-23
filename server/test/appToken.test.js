import { describe, expect, it } from 'vitest';
import { createMemoryCache } from '../src/cache/memoryCache.js';
import { createAppTokenService } from '../src/auth/appToken.js';
import { signAppToken, TEST_APP_SECRET } from './helpers.js';

const setup = () => createAppTokenService(TEST_APP_SECRET, createMemoryCache());

describe('App 代登憑證', () => {
  it('有效憑證回傳大寫學號', async () => {
    expect(await setup().consume(signAppToken('112a0001'))).toBe('112A0001');
  });

  it('同一張憑證只能用一次（同時送也只有一次成功）', async () => {
    const svc = setup();
    const token = signAppToken('112A0001');
    const results = await Promise.all([svc.consume(token), svc.consume(token)]);
    expect(results.filter((r) => r === '112A0001')).toHaveLength(1);
    expect(await svc.consume(token)).toBeNull();
  });

  it('金鑰不符、iss／aud 不符都拒絕', async () => {
    const svc = setup();
    const wrongSecret = 'another-secret-another-secret-another-secret';
    expect(await svc.consume(signAppToken('112A0001', { secret: wrongSecret }))).toBeNull();
    expect(await svc.consume(signAppToken('112A0001', { issuer: 'someone' }))).toBeNull();
    expect(await svc.consume(signAppToken('112A0001', { audience: 'other' }))).toBeNull();
  });

  it('過期或有效期限超過 120 秒都拒絕', async () => {
    const svc = setup();
    expect(await svc.consume(signAppToken('112A0001', { expiresIn: -60 }))).toBeNull();
    expect(await svc.consume(signAppToken('112A0001', { expiresIn: 3600 }))).toBeNull();
  });

  it('學號格式不符、jti 太短、亂碼都拒絕', async () => {
    const svc = setup();
    expect(await svc.consume(signAppToken('112A0001/fz083'))).toBeNull();
    expect(await svc.consume(signAppToken('112A0001', { jti: 'x' }))).toBeNull();
    expect(await svc.consume('not-a-jwt')).toBeNull();
  });
});
