// @vitest-environment node
// node 环境：jsdom 的 Uint8Array 与 Node 的 TextEncoder 跨 realm，jose 的 instanceof 检查会失败
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { webcrypto } from 'node:crypto';
import { createPinia, setActivePinia } from 'pinia';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import axios, { AxiosError } from 'axios';
import { onCharacterRemoved, safeNext, useTokenStore, REFRESH_TTL_MS } from '../TokenStore';

const CLIENT_ID = 'test-client-id';
const JWKS_URI = 'https://example.test/jwks';

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>['privateKey'];

let privateKey: PrivateKey;

interface TokenOptions {
  audience?: string[];
  issuer?: string;
  expiresInSeconds?: number;
  characterId?: number;
  name?: string;
  scp?: string[];
}

const signToken = async (options: TokenOptions = {}) => {
  const expiresAt = Math.floor(Date.now() / 1000) + (options.expiresInSeconds ?? 300);
  return new SignJWT({ name: options.name ?? 'Test Pilot', scp: options.scp ?? ['esi-skills.read_skills.v1'] })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setSubject(`CHARACTER:EVE:${options.characterId ?? 1001}`)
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
  vi.stubGlobal('window', {
    history: { state: null, replaceState: vi.fn() },
    location: { pathname: '/sso/callback', origin: 'http://localhost:5173' },
  });

  const { privateKey: generatedPrivateKey, publicKey } = await generateKeyPair('RS256');
  privateKey = generatedPrivateKey;
  const jwk = await exportJWK(publicKey);
  const jwks = { keys: [{ ...jwk, kid: 'test-key', alg: 'RS256', use: 'sig' }] };

  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, json: async () => jwks })));
});

beforeEach(() => {
  setActivePinia(createPinia());
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(window.history.replaceState).mockClear();
  // 不同用例共用同一个 spy，先清掉上一个用例留下的调用记录和返回值
  vi.spyOn(axios, 'post').mockReset();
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

const tokenResponse = (accessToken: string, refreshToken = 'refresh-1') => ({
  status: 200,
  data: { access_token: accessToken, refresh_token: refreshToken },
});

/** 走一遍回调：预置 pending，token 端点返回给定 access token */
const login = async (
  store: ReturnType<typeof useTokenStore>,
  options: TokenOptions = {},
  refreshToken = 'refresh-1',
) => {
  sessionStorage.setItem(
    'sso-pending',
    JSON.stringify({ state: 'S', verifier: 'V', next: '/industry' }),
  );
  vi.spyOn(axios, 'post').mockResolvedValueOnce(tokenResponse(await signToken(options), refreshToken));
  return store.callbackHandler('code', 'S');
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('回调登录与校验', () => {
  it('正确的 token：记录角色与实际授权的 scope，并清掉地址栏', async () => {
    const store = useTokenStore();
    const result = await login(store, { characterId: 7, name: 'Alpha', scp: ['esi-assets.read_assets.v1'] });

    expect(result).toEqual({ path: '/industry', characterId: 7 });
    expect(window.history.replaceState).toHaveBeenCalled();
    expect(store.characters).toEqual([
      { id: 7, name: 'Alpha', scopes: ['esi-assets.read_assets.v1'], needsLogin: false },
    ]);
    expect(store.activeId).toBe(7);
  });

  it('token 请求体只有 client_id 与 code_verifier，没有 secret', async () => {
    const store = useTokenStore();
    await login(store);
    const body = vi.mocked(axios.post).mock.calls[0]![1] as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({
      grant_type: 'authorization_code',
      code: 'code',
      client_id: CLIENT_ID,
      code_verifier: 'V',
    });
  });

  it('state 不一致被拒绝，且不请求 token 端点', async () => {
    const store = useTokenStore();
    sessionStorage.setItem('sso-pending', JSON.stringify({ state: 'S', verifier: 'V', next: '/' }));
    const post = vi.spyOn(axios, 'post');
    const result = await store.callbackHandler('code', 'OTHER');
    expect(result.error).toBe('state');
    expect(post).not.toHaveBeenCalled();
    expect(store.characters).toEqual([]);
  });

  it.each([
    ['aud 缺少 "EVE Online"', { audience: [CLIENT_ID] }],
    ['aud 缺少 client_id', { audience: ['EVE Online'] }],
    ['iss 错误', { issuer: 'https://evil.example' }],
    ['已过期', { expiresInSeconds: -60 }],
  ])('%s 被拒绝', async (_label, options) => {
    const store = useTokenStore();
    const result = await login(store, options);
    expect(result.error).toBe('validate');
    expect(store.characters).toEqual([]);
  });

  it('https 形式的 iss 也接受', async () => {
    const store = useTokenStore();
    const result = await login(store, { issuer: 'https://login.eveonline.com' });
    expect(result.error).toBeUndefined();
  });
});

describe('token 存放', () => {
  it('access token 不落盘；refresh token 带有效期', async () => {
    const store = useTokenStore();
    const access = await signToken({ characterId: 7 });
    sessionStorage.setItem('sso-pending', JSON.stringify({ state: 'S', verifier: 'V', next: '/' }));
    vi.spyOn(axios, 'post').mockResolvedValueOnce(tokenResponse(access, 'rt-secret'));
    await store.callbackHandler('code', 'S');

    const raw = localStorage.getItem('sso-characters')!;
    expect(raw).not.toContain(access);
    const saved = JSON.parse(raw);
    expect(saved.characters['7'].refreshToken).toBe('rt-secret');
    expect(saved.characters['7'].refreshExpiresAt).toBeGreaterThan(Date.now() + REFRESH_TTL_MS - 5000);
  });

  it('refresh token 超过有效期后加载为需要重新登录', async () => {
    localStorage.setItem(
      'sso-characters',
      JSON.stringify({
        version: 1,
        activeId: 7,
        characters: {
          '7': { id: 7, name: 'Old', scopes: [], refreshToken: 'x', refreshExpiresAt: Date.now() - 1, addedAt: 1 },
        },
      }),
    );
    const store = useTokenStore();
    expect(store.characters[0]?.needsLogin).toBe(true);
    expect(await store.getValidAccessToken(7)).toBeUndefined();
  });

  it('safeNext 只允许站内路径', () => {
    expect(safeNext('/industry?x=1')).toBe('/industry?x=1');
    expect(safeNext('//evil.example')).toBe('/');
    expect(safeNext('https://evil.example')).toBe('/');
    expect(safeNext('/sso/callback')).toBe('/');
    expect(safeNext(undefined)).toBe('/');
  });
});

describe('多角色与退出', () => {
  it('两个角色互不影响，可切换，退出一个不影响另一个', async () => {
    const store = useTokenStore();
    await login(store, { characterId: 1, name: 'A' }, 'rt-a');
    await login(store, { characterId: 2, name: 'B' }, 'rt-b');
    expect(store.characters.map((c) => c.id)).toEqual([1, 2]);
    expect(store.activeId).toBe(2);
    store.setActive(1);
    expect(store.activeId).toBe(1);

    const removed: number[] = [];
    const off = onCharacterRemoved((id) => {
      removed.push(id);
    });
    const post = vi.spyOn(axios, 'post').mockResolvedValue({ status: 200, data: {} });
    await store.logout(1);
    off();

    expect(removed).toEqual([1]);
    expect(store.characters.map((c) => c.id)).toEqual([2]);
    expect(store.activeId).toBe(2);
    expect(JSON.parse(localStorage.getItem('sso-characters')!).characters['1']).toBeUndefined();
    const revokeBody = post.mock.calls[post.mock.calls.length - 1]![1] as URLSearchParams;
    expect(Object.fromEntries(revokeBody)).toEqual({
      token: 'rt-a',
      token_type_hint: 'refresh_token',
      client_id: CLIENT_ID,
    });
  });

  it('撤销失败也不影响本机清除', async () => {
    const store = useTokenStore();
    await login(store, { characterId: 1 });
    vi.spyOn(axios, 'post').mockRejectedValue(new Error('network'));
    await store.logout(1);
    expect(store.characters).toEqual([]);
  });
});

describe('刷新', () => {
  const failWith = (status: number) =>
    vi.spyOn(axios, 'post').mockRejectedValue(
      new AxiosError('failed', 'ERR', undefined, null, {
        status,
        headers: { 'retry-after': '30' },
      } as never),
    );

  /** 登录后内存里的 access token 算快过期；留够 30 秒，免得登录时碰上整秒就已经过期 */
  const loggedIn = async () => {
    const store = useTokenStore();
    await login(store, { characterId: 7, expiresInSeconds: 30 });
    // 登录那次换码请求不算刷新，先清掉调用记录
    vi.spyOn(axios, 'post').mockClear();
    return store;
  };

  it('只凭 client_id 刷新；refresh token 轮换时保存新的', async () => {
    const store = await loggedIn();
    const fresh = await signToken({ characterId: 7 });
    const post = vi.spyOn(axios, 'post').mockResolvedValue(tokenResponse(fresh, 'refresh-2'));
    expect(await store.getValidAccessToken(7)).toBe(fresh);
    expect(Object.fromEntries(post.mock.calls[0]![1] as URLSearchParams)).toEqual({
      grant_type: 'refresh_token',
      refresh_token: 'refresh-1',
      client_id: CLIENT_ID,
    });
    expect(JSON.parse(localStorage.getItem('sso-characters')!).characters['7'].refreshToken).toBe('refresh-2');
  });

  it('并发请求只刷新一次', async () => {
    const store = await loggedIn();
    const fresh = await signToken({ characterId: 7 });
    const post = vi.spyOn(axios, 'post').mockResolvedValue(tokenResponse(fresh));
    await Promise.all([store.getValidAccessToken(7), store.getValidAccessToken(7)]);
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('429 保留 token，Retry-After 到期前不再请求', async () => {
    const store = await loggedIn();
    const post = failWith(429);
    await store.getValidAccessToken(7);
    await store.getValidAccessToken(7);
    expect(post).toHaveBeenCalledTimes(1);
    expect(store.characters[0]?.needsLogin).toBe(false);
  });

  it('400（refresh token 失效）标记为需要重新登录', async () => {
    const store = await loggedIn();
    failWith(400);
    expect(await store.getValidAccessToken(7)).toBeUndefined();
    expect(store.characters[0]?.needsLogin).toBe(true);
  });
});
