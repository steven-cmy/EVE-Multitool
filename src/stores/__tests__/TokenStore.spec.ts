// @vitest-environment node
// node 环境：jsdom 的 Uint8Array 与 Node 的 TextEncoder 跨 realm，jose 的 instanceof 检查会失败
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createPinia, setActivePinia } from 'pinia';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import axios, { AxiosError } from 'axios';
import { useTokenStore } from '../TokenStore';

const CLIENT_ID = 'test-client-id';
const JWKS_URI = 'https://example.test/jwks';

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

let privateKey: PrivateKey;

interface TokenOptions {
  audience?: string[];
  issuer?: string;
  expiresInSeconds?: number;
}

const signToken = async (options: TokenOptions = {}) => {
  const expiresAt = Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? 300);
  return new SignJWT({})
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuer(options.issuer ?? 'login.eveonline.com')
    .setAudience(options.audience ?? ['EVE Online', CLIENT_ID])
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(privateKey);
};

/** 最小内存版 Storage：Node 26 的实验性 localStorage 全局会盖住 jsdom 的实现 */
const createStorage = (): Storage => {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => {
      map.delete(key);
    },
    setItem: (key: string, value: string) => {
      map.set(key, String(value));
    },
  } as Storage;
};

beforeAll(async () => {
  // jsdom 的 crypto 没有 subtle，jose 需要 WebCrypto
  vi.stubGlobal('crypto', webcrypto);
  vi.stubGlobal('localStorage', createStorage());
  vi.stubGlobal('sessionStorage', createStorage());

  const { privateKey: generatedPrivateKey, publicKey } = await generateKeyPair('RS256');
  privateKey = generatedPrivateKey;
  const jwk = await exportJWK(publicKey);
  const jwks = { keys: [{ ...jwk, kid: 'test-key', alg: 'RS256', use: 'sig' }] };

  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, json: async () => jwks })));
});

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  // 预置元数据缓存，避免测试里访问真实的 well-known 端点
  localStorage.setItem(
    'sso-auth-endpoint-spec',
    JSON.stringify({
      fetchedAt: Date.now(),
      spec: {
        jwks_uri: JWKS_URI,
        token_endpoint: 'https://example.test/token',
        authorization_endpoint: 'https://example.test/authorize',
      },
    }),
  );
  vi.stubEnv('VITE_EVE_ESI_CLIENT_ID', CLIENT_ID);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

describe('TokenStore.validateToken', () => {
  it('(a) 正确的 iss/aud 通过', async () => {
    const store = useTokenStore();
    store.accessToken = await signToken();

    const payload = await store.validateToken();

    expect(payload).toBeDefined();
    expect(payload?.iss).toBe('login.eveonline.com');
    expect(payload?.aud).toEqual(['EVE Online', CLIENT_ID]);
  });

  it('(b) aud 缺少 "EVE Online" 被拒绝', async () => {
    const store = useTokenStore();
    store.accessToken = await signToken({ audience: [CLIENT_ID] });

    expect(await store.validateToken()).toBeUndefined();
  });

  it('(c) aud 缺少 client_id 被拒绝', async () => {
    const store = useTokenStore();
    store.accessToken = await signToken({ audience: ['EVE Online'] });

    expect(await store.validateToken()).toBeUndefined();
  });

  it('(d) iss 错误被拒绝', async () => {
    const store = useTokenStore();
    store.accessToken = await signToken({ issuer: 'https://evil.example' });

    expect(await store.validateToken()).toBeUndefined();
  });

  it('(e) 已过期被拒绝', async () => {
    const store = useTokenStore();
    store.accessToken = await signToken({ expiresInSeconds: -60 });

    expect(await store.validateToken()).toBeUndefined();
  });

  it('(f) https 形式的 iss 也接受', async () => {
    const store = useTokenStore();
    store.accessToken = await signToken({ issuer: 'https://login.eveonline.com' });

    expect(await store.validateToken()).toBeDefined();
  });
});

describe('TokenStore 刷新失败', () => {
  const failWith = (status: number) =>
    vi.spyOn(axios, 'post').mockRejectedValue(
      new AxiosError('failed', 'ERR', undefined, null, {
        status,
        headers: { 'retry-after': '30' },
      } as never),
    );

  const expiringStore = async () => {
    localStorage.setItem('sso-refresh-token', 'refresh');
    const store = useTokenStore();
    store.refreshToken = 'refresh';
    store.accessToken = await signToken({ expiresInSeconds: 1 });
    return store;
  };

  it('429 保留 token，Retry-After 到期前不再请求', async () => {
    const post = failWith(429);
    const store = await expiringStore();
    await store.getValidAccessToken();
    await store.getValidAccessToken();
    expect(post).toHaveBeenCalledTimes(1);
    expect(store.refreshToken).toBe('refresh');
    post.mockRestore();
  });

  it('400（refresh token 失效）清掉 token', async () => {
    const post = failWith(400);
    const store = await expiringStore();
    await store.getValidAccessToken();
    expect(store.refreshToken).toBe('');
    post.mockRestore();
  });
});
