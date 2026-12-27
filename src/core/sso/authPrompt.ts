import { onScopeDispose, shallowRef, watch } from 'vue';
import { useTokenStore, type CharacterInfo } from './TokenStore';

/**
 * 全站唯一的授权请求入口。需要登录或授权时调用 `useAuth().ensure(…)`（点了功能）或放一个
 * `AuthHint`（页面上的提示），都由标题栏账号按钮下的弹层说明用途、列出权限并给登录按钮。
 */

/** 还差什么：没有登录角色、登录失效、缺权限 */
export type AuthNeed = 'login' | 'expired' | 'grant';

/** 授权回来后接着做的操作；要能存成 JSON */
export interface AuthResume {
  action: string;
  payload?: unknown;
}

export interface AuthRequest {
  /** 功能要用到的全部 scope；弹层只列还缺的，已有的权限自动保留 */
  scopes: readonly string[];
  /** 哪个功能、为什么要用（已翻译） */
  reason: string;
  /** 给哪个角色授权；默认当前角色 */
  characterId?: number;
  /** ESI 已经拒绝过：即使本机记录显示权限齐全，也要重新授权 */
  refused?: boolean;
  /** 授权后回到的站内路径；默认当前页面 */
  redirect?: string;
  resume?: AuthResume;
}

export const authNeed = (
  character: Pick<CharacterInfo, 'scopes' | 'needsLogin'> | undefined,
  scopes: readonly string[],
): AuthNeed | undefined => {
  if (!character) return 'login';
  if (character.needsLogin) return 'expired';
  return scopes.every((scope) => character.scopes.includes(scope)) ? undefined : 'grant';
};

/** 正在显示的请求；弹层在 AccountMenu 里 */
export const authPrompt = shallowRef<AuthRequest>();
export const askAuth = (request: AuthRequest) => {
  // 每次都是新对象：同一个请求再点一次也会重新提示
  authPrompt.value = { ...request };
};
export const closeAuth = () => {
  authPrompt.value = undefined;
};

export function useAuth() {
  const tokens = useTokenStore();
  const characterOf = (id?: number): CharacterInfo | undefined =>
    id === undefined ? tokens.activeCharacter : tokens.characters.find((row) => row.id === id);
  const need = (scopes: readonly string[], id?: number) => authNeed(characterOf(id), scopes);
  /** 权限齐全时返回 true；否则在标题栏弹出授权说明并返回 false */
  const ensure = (request: AuthRequest): boolean => {
    if (!need(request.scopes, request.characterId)) return true;
    askAuth(request);
    return false;
  };
  return { characterOf, need, ensure };
}

// ---- 授权后接着做刚才的操作 ----
const RESUME_KEY = 'sso-resume';
/** 回到页面后多久内有效：过了就不再自动执行，免得用户已经在做别的 */
const RESUME_TTL_MS = 30_000;

const resumed = shallowRef<AuthResume & { until: number }>();

/** 去登录页之前记下要接着做什么；没有时清掉上一次留下的 */
export const rememberResume = (resume: AuthResume | undefined) => {
  try {
    if (resume) sessionStorage.setItem(RESUME_KEY, JSON.stringify(resume));
    else sessionStorage.removeItem(RESUME_KEY);
  } catch {
    // 存不了只是不能自动接着做
  }
};

/** 登录回调结束时调用：只有授权成功才接着做 */
export const settleResume = (ok: boolean) => {
  resumed.value = undefined;
  try {
    const raw = sessionStorage.getItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
    if (ok && raw) {
      resumed.value = { ...(JSON.parse(raw) as AuthResume), until: Date.now() + RESUME_TTL_MS };
    }
  } catch {
    // 内容损坏时当作没有
  }
};

/** 授权回来后执行一次 `run`；`accept` 返回 false 时留给别的组件 */
export function useAuthResume<T = undefined>(
  action: string,
  run: (payload: T) => unknown,
  accept: (payload: T) => boolean = () => true,
) {
  const stop = watch(
    resumed,
    (value) => {
      if (value?.action !== action || value.until < Date.now()) return;
      if (!accept(value.payload as T)) return;
      resumed.value = undefined;
      void run(value.payload as T);
    },
    { immediate: true },
  );
  onScopeDispose(stop);
}
