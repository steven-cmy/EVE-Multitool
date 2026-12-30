import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { isAuthError, isEsiRequestError, type EsiErrorKind } from '@/core/esi/authed';
import { SCOPE_SKILLS, SCOPE_STANDINGS } from '@/core/esi/scopes';
import { loadSkills, loadStandings } from '@/core/esi/social';
import { useAuth } from '@/core/sso/authPrompt';
import { useTokenStore } from '@/core/sso/TokenStore';
import { agentAccess, type AgentAccess, type SocialState } from '@/shared/standing/agentAccess';
import type { Agent } from '../domain/data';

export const ACCESS_SCOPES = [SCOPE_SKILLS, SCOPE_STANDINGS];

/** 当前角色现在能接哪些代理人的任务；换角色时重读 */
export function useAgentAccess() {
  const { t } = useI18n();
  const tokens = useTokenStore();
  const { need } = useAuth();

  const authorized = computed(() => !need(ACCESS_SCOPES));
  const social = shallowRef<SocialState>();
  const busy = ref(false);
  const failure = ref<{ kind: EsiErrorKind; seconds?: number }>();
  let latest = 0;

  const reload = async () => {
    const mine = ++latest;
    const id = tokens.activeCharacter?.id;
    failure.value = undefined;
    busy.value = authorized.value;
    if (!authorized.value || !id) return;
    try {
      const [standings, skill] = await Promise.all([loadStandings(id), loadSkills(id)]);
      if (mine !== latest) return;
      social.value = {
        standings: new Map(standings.map((row) => [row.from_id, row.standing])),
        skill,
      };
    } catch (error) {
      if (mine !== latest) return;
      failure.value = isEsiRequestError(error)
        ? { kind: error.kind, seconds: error.retryAfterSeconds }
        : { kind: 'network' };
    } finally {
      if (mine === latest) busy.value = false;
    }
  };
  watch(
    [() => tokens.activeCharacter?.id, authorized],
    () => {
      social.value = undefined;
      void reload();
    },
    { immediate: true },
  );

  /** ESI 说登录失效或缺权限：重试没有用，要重新授权 */
  const refused = computed(() => isAuthError(failure.value?.kind));
  const error = computed(() => {
    const { kind, seconds } = failure.value ?? {};
    return kind && !refused.value
      ? t(`character.errors.${kind}`, { seconds: seconds ?? 60 })
      : undefined;
  });

  /** 只判断普通和科研的；其他种类有别的条件，声望和技能还没读到时也没有 */
  const accessOf = (agent: Agent): AgentAccess | undefined =>
    social.value && (agent.kind === 'basic' || agent.kind === 'research')
      ? agentAccess(agent, social.value)
      : undefined;

  return { authorized, busy, error, refused, reload, accessOf };
}
