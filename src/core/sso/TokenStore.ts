import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import axios from 'axios';
import pkceChallenge from 'pkce-challenge';
import * as jose from 'jose';
import { normalizeScopes } from '@/core/esi/scopes';
import { clearCharacterData } from '@/core/db/db';
import { ssoClientId } from '@/core/runtimeConfig';

/**
 * EVE SSO（OAuth2 授权码 + PKCE，纯前端公开客户端：只发 client_id 与 code_verifier，没有 secret）。
 *
 * 多角色：每个角色独立 token，可切换、可单独退出。
 * 存放（防泄漏措施 3）：
 * - access token 只在内存里（刷新页面后按需用 refresh token 换新的）；
 * - refresh token 存 localStorage，且有滑动有效期（`REFRESH_TTL_MS`，每次成功刷新后重新计时），
 *   过期即作废、要求重新登录；
 * - 退出时清除本机全部 token，并向 CCP 撤销 refresh token。
 * 取舍：纯前端无法抵御 XSS（能读页面的就能读 localStorage），所以靠 CSP、只读 scope、短有效期、可撤销来限制损失。
 */

const STORAGE_KEY = 'sso-characters';
const PENDING_KEY = 'sso-pending';
const SPEC_KEY = 'sso-auth-endpoint-spec';
/** 旧版本单角色存放的键，加载时清掉 */
const LEGACY_KEYS = ['sso-access-token', 'sso-refresh-token', 'sso-state', 'sso-code-verifier'];

/** refresh token 在本机的最长闲置时间；超过就当作失效 */
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** 端点元数据缓存 24 小时（规范要求缓存“合理时间”，不能永久缓存） */
const SPEC_TTL_MS = 24 * 60 * 60 * 1000;
/** access token 剩余有效期小于这个值就刷新 */
const REFRESH_MARGIN_SECONDS = 60;
const DEFAULT_WELL_KNOWN = 'https://login.eveonline.com/.well-known/oauth-authorization-server';
/** CCP 的 iss 既可能是裸主机名，也可能是带 scheme 的 URL */
const EXPECTED_ISSUERS = ['login.eveonline.com', 'https://login.eveonline.com'];

interface AuthServerSpec {
  authorization_endpoint?: string;
  token_endpoint?: string;
  jwks_uri?: string;
  revocation_endpoint?: string;
  [key: string]: string | undefined;
}

interface StoredCharacter {
  id: number;
  name: string;
  scopes: string[];
  /** 空串表示已失效，需要重新登录 */
  refreshToken: string;
  /** 本机 refresh token 作废的时刻（毫秒） */
  refreshExpiresAt: number;
  addedAt: number;
}

interface StoredState {
  version: 1;
  activeId: number | null;
  characters: Record<string, StoredCharacter>;
}

interface PendingLogin {
  state: string;
  verifier: string;
  next: string;
}

/** 对外可见的角色信息（不含任何 token） */
export interface CharacterInfo {
  id: number;
  name: string;
  scopes: string[];
  /** refresh token 已失效或过期，需要重新登录 */
  needsLogin: boolean;
}

/** 角色被移除（退出）时的回调，用来清理该角色的本机数据 */
const removalListeners = new Set<(characterId: number) => void | Promise<void>>();
export const onCharacterRemoved = (listener: (characterId: number) => void | Promise<void>) => {
  removalListeners.add(listener);
  return () => removalListeners.delete(listener);
};

export const characterPortraitUrl = (characterId: number, size = 64) =>
  `https://images.evetech.net/characters/${characterId}/portrait?size=${size}`;

/** 登录后只允许跳回站内路径，避免被构造成开放重定向 */
export const safeNext = (next: string | undefined | null): string => {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) {
    return '/';
  }
  if (next.startsWith('/sso/')) {
    return '/';
  }
  return next;
};

const readSpec = (): AuthServerSpec | null => {
  try {
    const parsed = JSON.parse(localStorage.getItem(SPEC_KEY) ?? 'null') as {
      fetchedAt?: number;
      spec?: AuthServerSpec;
    } | null;
    if (!parsed || typeof parsed.fetchedAt !== 'number' || !parsed.spec) {
      return null;
    }
    return Date.now() - parsed.fetchedAt > SPEC_TTL_MS ? null : parsed.spec;
  } catch {
    return null;
  }
};

/** JWKS 按 URI 只创建一次 */
const jwksSets = new Map<string, ReturnType<typeof jose.createRemoteJWKSet>>();
const getJwks = (uri: string) => {
  let set = jwksSets.get(uri);
  if (!set) {
    set = jose.createRemoteJWKSet(new URL(uri));
    jwksSets.set(uri, set);
  }
  return set;
};

const audiencesOf = (aud: unknown): string[] =>
  Array.isArray(aud)
    ? aud.filter((entry): entry is string => typeof entry === 'string')
    : typeof aud === 'string'
      ? [aud]
      : [];

const scopesOf = (scp: unknown): string[] =>
  Array.isArray(scp)
    ? scp.filter((entry): entry is string => typeof entry === 'string')
    : typeof scp === 'string'
      ? [scp]
      : [];

/** `sub` 形如 `CHARACTER:EVE:2112625428` */
const characterIdOf = (sub: unknown): number | undefined => {
  const match = typeof sub === 'string' ? /^CHARACTER:EVE:(\d+)$/.exec(sub) : null;
  return match?.[1] ? Number(match[1]) : undefined;
};

const clientId = () => ssoClientId();

const randomString = (length: number) => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint32Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (n) => alphabet[n % alphabet.length]).join('');
};

const loadState = (): StoredState => {
  for (const key of LEGACY_KEYS) {
    localStorage.removeItem(key);
  }
  const empty: StoredState = { version: 1, activeId: null, characters: {} };
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as StoredState | null;
    if (!parsed || parsed.version !== 1 || typeof parsed.characters !== 'object') {
      return empty;
    }
    const now = Date.now();
    for (const character of Object.values(parsed.characters)) {
      if (character.refreshToken && character.refreshExpiresAt <= now) {
        character.refreshToken = '';
      }
    }
    return parsed;
  } catch {
    return empty;
  }
};

export const useTokenStore = defineStore('TokenStore', () => {
  const stored = ref<StoredState>(loadState());
  /** access token 只放内存 */
  const accessTokens = new Map<number, string>();
  const refreshInFlight = new Map<number, Promise<string | undefined>>();
  /** token 端点返回 429 后，在这个时刻之前不再请求 */
  let refreshBlockedUntil = 0;
  /** 最近一次回调登录的失败原因（state / exchange / validate），供界面提示 */
  const lastLoginError = ref<string | null>(null);

  const persist = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stored.value));
    } catch {
      // 存储不可用时本次会话仍可使用内存里的 token
    }
  };

  const characters = computed<CharacterInfo[]>(() =>
    Object.values(stored.value.characters)
      .sort((a, b) => a.addedAt - b.addedAt)
      .map((c) => ({
        id: c.id,
        name: c.name,
        scopes: c.scopes,
        needsLogin: !c.refreshToken && !accessTokens.has(c.id),
      })),
  );
  const activeId = computed(() => stored.value.activeId);
  const activeCharacter = computed(() => characters.value.find((c) => c.id === activeId.value));
  const isLoggedIn = computed(() => characters.value.some((c) => !c.needsLogin));

  const getSpec = async (): Promise<AuthServerSpec> => {
    const cached = readSpec();
    if (cached) {
      return cached;
    }
    const endpoint =
      (import.meta.env.VITE_EVE_ESI_WELL_KNOWN_ENDPOINT as string | undefined) || DEFAULT_WELL_KNOWN;
    const spec = (await axios.get(endpoint)).data as AuthServerSpec;
    try {
      localStorage.setItem(SPEC_KEY, JSON.stringify({ fetchedAt: Date.now(), spec }));
    } catch {
      // 忽略
    }
    return spec;
  };

  const redirectUri = () =>
    new URL(`${import.meta.env.BASE_URL}sso/callback`, window.location.origin).href;

  /** 生成授权地址；传 characterId 表示给已有角色追加 scope（会合并该角色已有的 scope） */
  async function generateAuthUrl(
    scope: string | readonly string[] | undefined,
    next: string,
    characterId?: number,
  ): Promise<string> {
    const existing = characterId ? stored.value.characters[String(characterId)]?.scopes : [];
    const scopes = normalizeScopes([...normalizeScopes(scope), ...(existing ?? [])]);
    const challenge = await pkceChallenge();
    const pending: PendingLogin = {
      state: randomString(32),
      verifier: challenge.code_verifier,
      next: safeNext(next),
    };
    sessionStorage.setItem(PENDING_KEY, JSON.stringify(pending));
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: clientId(),
      redirect_uri: redirectUri(),
      scope: scopes.join(' '),
      state: pending.state,
      code_challenge: challenge.code_challenge,
      code_challenge_method: 'S256',
    });
    const endpoint =
      (await getSpec()).authorization_endpoint || 'https://login.eveonline.com/v2/oauth/authorize';
    return `${endpoint}?${query.toString()}`;
  }

  const takePending = (): PendingLogin | undefined => {
    const raw = sessionStorage.getItem(PENDING_KEY);
    sessionStorage.removeItem(PENDING_KEY);
    try {
      return raw ? (JSON.parse(raw) as PendingLogin) : undefined;
    } catch {
      return undefined;
    }
  };

  async function validateAccessToken(token: string): Promise<jose.JWTPayload | undefined> {
    try {
      const jwksUri = (await getSpec()).jwks_uri || 'https://login.eveonline.com/oauth/jwks';
      const { payload } = await jose.jwtVerify(token, getJwks(jwksUri), {
        issuer: EXPECTED_ISSUERS,
        audience: 'EVE Online',
      });
      // 规范要求 aud 同时包含 client_id 和 "EVE Online"
      if (!audiencesOf(payload.aud).includes(clientId())) {
        console.error('Access token audience does not include the client id');
        return undefined;
      }
      return payload;
    } catch (error) {
      console.error('JWT verification failed:', (error as Error)?.message);
      return undefined;
    }
  }

  /** 保存一次 token 响应；refresh token 每次都可能变，必须用新的覆盖 */
  function saveTokens(
    characterId: number,
    accessToken: string,
    refreshToken: string | undefined,
  ) {
    accessTokens.set(characterId, accessToken);
    const character = stored.value.characters[String(characterId)];
    if (character) {
      if (refreshToken) {
        character.refreshToken = refreshToken;
      }
      if (character.refreshToken) {
        character.refreshExpiresAt = Date.now() + REFRESH_TTL_MS;
      }
      persist();
    }
  }

  /** 处理回调：成功返回要跳转的站内路径，失败返回 { path, error } */
  async function runCallback(
    authorizationCode: string | undefined,
    stateValue: string | undefined,
  ): Promise<{ path: string; error?: string; characterId?: number }> {
    // 防泄漏措施 5：取到 code 后立刻清掉地址栏里的 code / state
    window.history.replaceState(window.history.state, '', window.location.pathname);

    lastLoginError.value = null;
    const pending = takePending();
    const fallback = safeNext(pending?.next);
    if (!pending || !authorizationCode || !stateValue || stateValue !== pending.state) {
      return { path: fallback, error: 'state' };
    }

    let data: { access_token?: string; refresh_token?: string };
    try {
      const endpoint = (await getSpec()).token_endpoint || 'https://login.eveonline.com/v2/oauth/token';
      data = (
        await axios.post(
          endpoint,
          new URLSearchParams({
            grant_type: 'authorization_code',
            code: authorizationCode,
            client_id: clientId(),
            code_verifier: pending.verifier,
          }),
          { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
        )
      ).data;
    } catch (error) {
      console.error('Token exchange failed:', axios.isAxiosError(error) ? error.response?.status : '');
      return { path: fallback, error: 'exchange' };
    }
    if (!data.access_token) {
      return { path: fallback, error: 'exchange' };
    }

    const payload = await validateAccessToken(data.access_token);
    const id = characterIdOf(payload?.sub);
    if (!payload || !id) {
      return { path: fallback, error: 'validate' };
    }

    const now = Date.now();
    const previous = stored.value.characters[String(id)];
    stored.value.characters[String(id)] = {
      id,
      name: typeof payload.name === 'string' ? payload.name : String(id),
      // 以 token 的 scp 为准：用户可能没有勾选全部
      scopes: scopesOf(payload.scp),
      refreshToken: data.refresh_token ?? '',
      refreshExpiresAt: now + REFRESH_TTL_MS,
      addedAt: previous?.addedAt ?? now,
    };
    stored.value.activeId = id;
    accessTokens.set(id, data.access_token);
    persist();
    return { path: fallback, characterId: id };
  }

  async function callbackHandler(
    authorizationCode: string | undefined,
    stateValue: string | undefined,
  ) {
    const result = await runCallback(authorizationCode, stateValue);
    lastLoginError.value = result.error ?? null;
    return result;
  }

  const isExpiringSoon = (token: string) => {
    try {
      const { exp } = jose.decodeJwt(token);
      return typeof exp !== 'number' || exp - REFRESH_MARGIN_SECONDS <= Date.now() / 1000;
    } catch {
      return true;
    }
  };

  /** 作废某角色的 refresh token（保留角色记录，提示重新登录） */
  function invalidate(characterId: number) {
    accessTokens.delete(characterId);
    const character = stored.value.characters[String(characterId)];
    if (character) {
      character.refreshToken = '';
      persist();
    }
  }

  async function refreshAccessToken(characterId: number): Promise<string | undefined> {
    const character = stored.value.characters[String(characterId)];
    if (!character?.refreshToken) {
      return undefined;
    }
    if (character.refreshExpiresAt <= Date.now()) {
      invalidate(characterId);
      return undefined;
    }
    if (Date.now() < refreshBlockedUntil) {
      return undefined;
    }
    try {
      const endpoint = (await getSpec()).token_endpoint || 'https://login.eveonline.com/v2/oauth/token';
      const response = await axios.post(
        endpoint,
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: character.refreshToken,
          client_id: clientId(),
        }),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      const accessToken = response.data?.access_token as string | undefined;
      if (!accessToken) {
        return undefined;
      }
      saveTokens(characterId, accessToken, response.data.refresh_token);
      return accessToken;
    } catch (error) {
      const response = axios.isAxiosError(error) ? error.response : undefined;
      console.error('Token refresh failed:', response?.status ?? 'network');
      if (response?.status === 429) {
        const retryAfter = Number(response.headers?.['retry-after']);
        refreshBlockedUntil = Date.now() + (retryAfter > 0 ? retryAfter : 60) * 1000;
      }
      // 只有服务器明确拒绝（refresh token 失效）才作废；限流、5xx、断网保留 token
      if (response?.status === 400 || response?.status === 401) {
        invalidate(characterId);
      }
      return undefined;
    }
  }

  /** 取某角色可用的 access token：快过期先刷新，并发调用只刷新一次 */
  async function getValidAccessToken(characterId?: number): Promise<string | undefined> {
    const id = characterId ?? stored.value.activeId;
    if (!id) {
      return undefined;
    }
    const current = accessTokens.get(id);
    if (current && !isExpiringSoon(current)) {
      return current;
    }
    let pending = refreshInFlight.get(id);
    if (!pending) {
      pending = refreshAccessToken(id).finally(() => refreshInFlight.delete(id));
      refreshInFlight.set(id, pending);
    }
    return pending;
  }

  /** 强制刷新（收到 401 后用） */
  function forceRefresh(characterId: number): Promise<string | undefined> {
    accessTokens.delete(characterId);
    return getValidAccessToken(characterId);
  }

  function hasScope(characterId: number, scope: string): boolean {
    return stored.value.characters[String(characterId)]?.scopes.includes(scope) ?? false;
  }

  function setActive(characterId: number) {
    if (stored.value.characters[String(characterId)]) {
      stored.value.activeId = characterId;
      persist();
    }
  }

  /** 向 CCP 撤销 refresh token；失败只记录，不影响本机清除 */
  async function revoke(refreshToken: string) {
    try {
      const spec = await getSpec();
      await axios.post(
        spec.revocation_endpoint || 'https://login.eveonline.com/v2/oauth/revoke',
        new URLSearchParams({
          token: refreshToken,
          token_type_hint: 'refresh_token',
          client_id: clientId(),
        }),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
    } catch (error) {
      console.warn('Token revocation failed:', axios.isAxiosError(error) ? error.response?.status : '');
    }
  }

  /** 退出一个角色：先本机清除，再通知清理数据，最后尽力撤销 */
  async function logout(characterId: number) {
    const character = stored.value.characters[String(characterId)];
    if (!character) {
      return;
    }
    const refreshToken = character.refreshToken;
    accessTokens.delete(characterId);
    delete stored.value.characters[String(characterId)];
    if (stored.value.activeId === characterId) {
      stored.value.activeId = characters.value[0]?.id ?? null;
    }
    persist();
    await Promise.allSettled([
      clearCharacterData(characterId),
      ...[...removalListeners].map((listener) => listener(characterId)),
    ]);
    if (refreshToken) {
      await revoke(refreshToken);
    }
  }

  async function logoutAll() {
    await Promise.allSettled(characters.value.map((c) => logout(c.id)));
  }

  return {
    characters,
    activeId,
    activeCharacter,
    isLoggedIn,
    lastLoginError,
    generateAuthUrl,
    callbackHandler,
    getValidAccessToken,
    forceRefresh,
    hasScope,
    setActive,
    logout,
    logoutAll,
  };
});
