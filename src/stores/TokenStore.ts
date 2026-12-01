import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import { useRouter } from 'vue-router';
import axios from 'axios';
import pkceChallenge from 'pkce-challenge';
import * as jose from 'jose';

// 取舍说明：纯前端应用没有比 localStorage 更安全的地方存放 token
//（XSS 能读 localStorage，也能读内存；要真正隔离就得加后端，已决定不做）。
const ACCESS_TOKEN_KEY = 'sso-access-token';
const REFRESH_TOKEN_KEY = 'sso-refresh-token';
const SPEC_KEY = 'sso-auth-endpoint-spec';

/** 端点元数据缓存 24 小时（规范要求缓存"合理时间"，不能永久缓存） */
const SPEC_TTL_MS = 24 * 60 * 60 * 1000;
/** access token 剩余有效期小于这个值就刷新 */
const REFRESH_MARGIN_SECONDS = 60;
const DEFAULT_WELL_KNOWN =
  'https://login.eveonline.com/.well-known/oauth-authorization-server';
/** CCP 的 iss 既可能是裸主机名，也可能是带 scheme 的 URL */
const EXPECTED_ISSUERS = ['login.eveonline.com', 'https://login.eveonline.com'];

interface AuthServerSpec {
  authorization_endpoint?: string;
  token_endpoint?: string;
  jwks_uri?: string;
  [key: string]: string | undefined;
}

interface CachedSpec {
  fetchedAt: number;
  spec: AuthServerSpec;
}

const readCachedSpec = (): AuthServerSpec | null => {
  const raw = localStorage.getItem(SPEC_KEY);
  if (!raw) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as CachedSpec | AuthServerSpec;
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    // 旧格式（没有 fetchedAt）一律当作过期
    if (!('fetchedAt' in parsed) || typeof parsed.fetchedAt !== 'number') {
      return null;
    }
    if (!('spec' in parsed) || typeof parsed.spec !== 'object' || parsed.spec === null) {
      return null;
    }
    if (Date.now() - parsed.fetchedAt > SPEC_TTL_MS) {
      return null;
    }
    return parsed.spec;
  } catch {
    return null;
  }
};

const writeCachedSpec = (spec: AuthServerSpec) => {
  localStorage.setItem(SPEC_KEY, JSON.stringify({ fetchedAt: Date.now(), spec }));
};

/** JWKS 按 URI 只创建一次（原来每次校验都新建一个） */
const jwksSets = new Map<string, ReturnType<typeof jose.createRemoteJWKSet>>();

const getJwks = (uri: string) => {
  let set = jwksSets.get(uri);
  if (!set) {
    set = jose.createRemoteJWKSet(new URL(uri));
    jwksSets.set(uri, set);
  }
  return set;
};

const audiencesOf = (aud: unknown): string[] => {
  if (Array.isArray(aud)) {
    return aud.filter((entry): entry is string => typeof entry === 'string');
  }
  return typeof aud === 'string' ? [aud] : [];
};

export const useTokenStore = defineStore('TokenStore', () => {
  const accessToken = ref(localStorage.getItem(ACCESS_TOKEN_KEY) || '');
  const refreshToken = ref(localStorage.getItem(REFRESH_TOKEN_KEY) || '');
  const stateLength = 15;
  const state = ref();
  const router = useRouter();

  /** 共享的刷新 Promise：并发的 getValidAccessToken 只触发一次刷新 */
  let refreshInFlight: Promise<string | undefined> | null = null;
  /** token 端点返回 429 后，在这个时刻之前不再请求 */
  let refreshBlockedUntil = 0;

  const getSpec = async (): Promise<AuthServerSpec> => {
    const cached = readCachedSpec();
    if (cached) {
      return cached;
    }
    const wellKnownEndpoint =
      (import.meta.env.VITE_EVE_ESI_WELL_KNOWN_ENDPOINT as string | undefined) ||
      DEFAULT_WELL_KNOWN;
    const response = await axios.get(wellKnownEndpoint);
    const spec = response.data as AuthServerSpec;
    writeCachedSpec(spec);
    return spec;
  };

  const authEndpointUrl = computed(
    async () =>
      (await getSpec()).authorization_endpoint || 'https://login.eveonline.com/v2/oauth/authorize',
  );
  const tokenEndpointUrl = computed(
    async () => (await getSpec()).token_endpoint || 'https://login.eveonline.com/v2/oauth/token',
  );
  const jwksEndpointUrl = computed(
    async () => (await getSpec()).jwks_uri || 'https://login.eveonline.com/oauth/jwks',
  );

  function setState() {
    const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const cryptoArray = new Uint32Array(stateLength);
    crypto.getRandomValues(cryptoArray);
    state.value = Array.from(cryptoArray, (num) => characters[num % characters.length]).join('');
    sessionStorage.setItem('sso-state', state.value);
    return state.value;
  }

  function checkState(inputState: string) {
    state.value = sessionStorage.getItem('sso-state') || '';
    sessionStorage.removeItem('sso-state');
    return state.value !== '' && inputState === state.value;
  }

  async function generatePkceChallenge() {
    const challenge = await pkceChallenge();
    sessionStorage.setItem('sso-code-verifier', challenge.code_verifier);
    return challenge.code_challenge;
  }

  async function generateAuthUrl(scope: string, next: string): Promise<string> {
    const state = setState() + next;
    const query = new URLSearchParams({
      response_type: 'code',
      client_id: import.meta.env.VITE_EVE_ESI_CLIENT_ID,
      redirect_uri: new URL(router.resolve({ name: 'sso-callback' }).path, window.location.origin)
        .href,
      scope: scope,
      state: state,
      code_challenge: await generatePkceChallenge(),
      code_challenge_method: 'S256',
    });
    return `${await authEndpointUrl.value}?${query.toString()}`;
  }

  async function callbackHandler(
    authorizationCode: string,
    stateValue: string,
  ): Promise<string | { name: string }> {
    const next = stateValue.substring(stateLength);
    const receivedState = stateValue.substring(0, stateLength);

    if (!checkState(receivedState)) {
      console.error('State mismatch in SSO callback');
      return next || { name: 'home' };
    }
    if ((await exchangeToken(authorizationCode)) === undefined) {
      console.error('Failed to exchange token in SSO callback');
      return next || { name: 'home' };
    }
    const payload = await validateToken();
    if (!payload) {
      console.error('Token validation failed in SSO callback');
      return next || { name: 'home' };
    }
    return next || { name: 'home' };
  }

  function saveTokens(newAccessToken: string, newRefreshToken?: string) {
    accessToken.value = newAccessToken;
    localStorage.setItem(ACCESS_TOKEN_KEY, newAccessToken);
    // refresh token 每次刷新都可能变化，必须保存新的
    if (newRefreshToken) {
      refreshToken.value = newRefreshToken;
      localStorage.setItem(REFRESH_TOKEN_KEY, newRefreshToken);
    }
  }

  async function exchangeToken(authorizationCode: string): Promise<string | undefined> {
    const codeVerifier = sessionStorage.getItem('sso-code-verifier');
    sessionStorage.removeItem('sso-code-verifier');
    if (!codeVerifier) {
      console.error('Code verifier not found in session storage');
      return undefined;
    }

    try {
      const response = await axios.post(
        await tokenEndpointUrl.value,
        new URLSearchParams({
          grant_type: 'authorization_code',
          code: authorizationCode,
          client_id: import.meta.env.VITE_EVE_ESI_CLIENT_ID,
          code_verifier: codeVerifier,
        }),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );
      if (response.status !== 200) {
        console.error('Failed to exchange token:', response.statusText);
        return undefined;
      }
      saveTokens(response.data.access_token, response.data.refresh_token);
      return accessToken.value;
    } catch (error) {
      console.error('Error exchanging token:', error);
      return undefined;
    }
  }

  async function validateToken(): Promise<jose.JWTPayload | undefined> {
    if (!accessToken.value) {
      accessToken.value = localStorage.getItem(ACCESS_TOKEN_KEY) || '';
      if (!accessToken.value) {
        console.error('No access token found');
        clearTokens();
        return undefined;
      }
    }

    try {
      const { payload } = await jose.jwtVerify(accessToken.value, getJwks(await jwksEndpointUrl.value), {
        issuer: EXPECTED_ISSUERS,
        audience: 'EVE Online',
      });

      // 规范要求 aud 同时包含 client_id 和 "EVE Online"
      const clientId = import.meta.env.VITE_EVE_ESI_CLIENT_ID as string | undefined;
      const audiences = audiencesOf(payload.aud);
      if (!clientId || !audiences.includes(clientId)) {
        console.error('Access token audience does not include the client id');
        return undefined;
      }

      return payload;
    } catch (error) {
      console.error('JWT verification failed:', error);
      return undefined;
    }
  }

  const isExpiringSoon = (token: string) => {
    try {
      const { exp } = jose.decodeJwt(token);
      if (typeof exp !== 'number') {
        return true;
      }
      return exp - REFRESH_MARGIN_SECONDS <= Date.now() / 1000;
    } catch {
      return true;
    }
  };

  async function refreshAccessToken(): Promise<string | undefined> {
    if (!refreshToken.value) {
      console.error('No refresh token found');
      clearTokens();
      return undefined;
    }
    if (Date.now() < refreshBlockedUntil) {
      return undefined;
    }
    try {
      const response = await axios.post(
        await tokenEndpointUrl.value,
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: refreshToken.value,
          client_id: import.meta.env.VITE_EVE_ESI_CLIENT_ID,
        }),
        {
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
        },
      );
      if (response.status !== 200) {
        console.error('Failed to refresh token:', response.statusText);
        return undefined;
      }
      saveTokens(response.data.access_token, response.data.refresh_token);
      return accessToken.value;
    } catch (error) {
      console.error('Error refreshing token:', error);
      const response = axios.isAxiosError(error) ? error.response : undefined;
      if (response?.status === 429) {
        const retryAfter = Number(response.headers?.['retry-after']);
        refreshBlockedUntil = Date.now() + (retryAfter > 0 ? retryAfter : 60) * 1000;
      }
      // 只有服务器明确拒绝（refresh token 失效）才登出；限流、5xx、断网保留 token
      if (response?.status === 400 || response?.status === 401) {
        clearTokens();
      }
      return undefined;
    }
  }

  /** 供授权请求用：token 快过期时先刷新，多个并发调用只刷新一次 */
  async function getValidAccessToken(): Promise<string | undefined> {
    if (!accessToken.value) {
      accessToken.value = localStorage.getItem(ACCESS_TOKEN_KEY) || '';
    }
    if (!accessToken.value) {
      return undefined;
    }
    if (!isExpiringSoon(accessToken.value)) {
      return accessToken.value;
    }
    if (!refreshInFlight) {
      refreshInFlight = refreshAccessToken().finally(() => {
        refreshInFlight = null;
      });
    }
    return refreshInFlight;
  }

  function clearTokens() {
    accessToken.value = '';
    refreshToken.value = '';
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  }

  return {
    accessToken,
    refreshToken,
    generateAuthUrl,
    callbackHandler,
    validateToken,
    refreshAccessToken,
    getValidAccessToken,
    clearTokens,
  };
});
