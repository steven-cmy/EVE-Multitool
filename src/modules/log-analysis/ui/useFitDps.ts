import { computed, reactive } from 'vue';
import { useSkillStore } from '@/modules/character';
import { estimateTheoreticalDps, type TheoreticalDps } from '@/modules/fitting';
import { isEsiRequestError } from '@/core/esi/authed';
import { getCurrentFitting } from '@/core/esi/currentShip';
import { SCOPE_ASSETS, SCOPE_SHIP } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { Player } from '../domain/players';

export type FitDpsState =
  | { status: 'loading' }
  | { status: 'ok'; shipName: string; theoretical: TheoreticalDps }
  | { status: 'error'; kind: 'missingScope' | 'unauthorized' | 'rateLimited' | 'noFit' | 'other'; retryAfter?: number };

/** 日志角色键 `id:<n>` → 数字 ID。 */
export const characterIdOf = (key: string): number | undefined => (key.startsWith('id:') ? Number(key.slice(3)) || undefined : undefined);

/**
 * 按当前舰船配装算理论 DPS（ESI 读舰船与资产，引擎计算）。
 * 只对已登录的角色可用；用户点击才请求，结果按玩家留在内存里。
 */
export function useFitDps() {
  const tokens = useTokenStore();
  const skills = useSkillStore();
  const results = reactive<Record<string, FitDpsState>>({});

  /** 玩家名下已登录、且在日志里出现过的 ESI 角色（取第一个）。 */
  const loggedIn = (p: Player) => tokens.characters.find((c) => !c.needsLogin && p.characters.some((k) => characterIdOf(k) === c.id));

  const available = computed(() => (p: Player) => !!loggedIn(p));
  const grantQuery = (p: Player) => {
    const c = loggedIn(p)!;
    return { character: c.id, scope: [...new Set([...c.scopes, SCOPE_SHIP, SCOPE_ASSETS])].join(' '), redirect: '/log-analysis' };
  };

  async function calc(p: Player): Promise<void> {
    const c = loggedIn(p);
    if (!c) return;
    results[p.id] = { status: 'loading' };
    try {
      const fitting = await getCurrentFitting(c.id);
      if (fitting.items.length === 0) {
        results[p.id] = { status: 'error', kind: 'noFit' };
        return;
      }
      const theoretical = await estimateTheoreticalDps(fitting, { ...skills.skills });
      results[p.id] = { status: 'ok', shipName: fitting.name, theoretical };
    } catch (error) {
      if (isEsiRequestError(error)) {
        const kind = error.kind === 'missingScope' || error.kind === 'unauthorized' || error.kind === 'rateLimited' ? error.kind : 'other';
        results[p.id] = { status: 'error', kind, retryAfter: error.retryAfterSeconds };
      } else results[p.id] = { status: 'error', kind: 'other' };
    }
  }

  return { results, available, loggedIn, grantQuery, calc };
}
