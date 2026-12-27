import { computed, reactive } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSkillStore } from '@/modules/character';
import { estimateTheoreticalDps, type TheoreticalDps } from '@/modules/fitting';
import { isAuthError, isEsiRequestError } from '@/core/esi/authed';
import { getCurrentFitting } from '@/core/esi/currentShip';
import { SCOPE_ASSETS, SCOPE_SHIP } from '@/core/esi/scopes';
import { askAuth, useAuth } from '@/core/sso/authPrompt';
import { useTokenStore } from '@/core/sso/TokenStore';
import type { Player } from '../domain/players';

export type FitDpsState =
  | { status: 'loading' }
  | { status: 'ok'; shipName: string; theoretical: TheoreticalDps }
  | { status: 'error'; kind: 'rateLimited' | 'noFit' | 'other'; retryAfter?: number };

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
  const loggedIn = (p: Player) => tokens.characters.find((c) => p.characters.some((k) => characterIdOf(k) === c.id));

  const available = computed(() => (p: Player) => !!loggedIn(p));
  const { ensure } = useAuth();
  const { t } = useI18n();

  async function calc(p: Player): Promise<void> {
    const c = loggedIn(p);
    if (!c) return;
    const auth = { scopes: [SCOPE_SHIP, SCOPE_ASSETS], reason: t('log.fit.authReason'), characterId: c.id, redirect: '/log-analysis' };
    if (!ensure(auth)) return;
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
        if (isAuthError(error.kind)) {
          delete results[p.id];
          return askAuth({ ...auth, refused: true });
        }
        const kind = error.kind === 'rateLimited' ? error.kind : 'other';
        results[p.id] = { status: 'error', kind, retryAfter: error.retryAfterSeconds };
      } else results[p.id] = { status: 'error', kind: 'other' };
    }
  }

  return { results, available, loggedIn, calc };
}
