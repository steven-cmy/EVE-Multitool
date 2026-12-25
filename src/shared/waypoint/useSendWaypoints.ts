import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { DEFAULT_SCOPES, SCOPE_WAYPOINT } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';
import { sendWaypoints, waypointFailure, WaypointError } from './waypoints';

export interface SendRequest {
  targets: number[];
  append: boolean;
  /** ESI 不接受 `targets` 时改发这个星系（玩家建筑可能已经不在） */
  fallback?: number;
}

/** 用当前角色把路点发到游戏，并给出进度、结果和缺授权的状态；界面自己决定怎么显示 */
export function useSendWaypoints() {
  const i18n = useI18n();
  const store = useTokenStore();
  const sending = ref(false);
  const needsLogin = ref(false);
  const message = ref('');

  const character = computed(() => store.activeCharacter);
  const scope = computed(() =>
    [...new Set([...(character.value?.scopes ?? DEFAULT_SCOPES), SCOPE_WAYPOINT])].join(' '),
  );

  const reasonOf = (error: unknown): string => {
    if (error instanceof WaypointError) {
      return i18n.t(`waypoint.${waypointFailure(error.status)}`, { status: error.status });
    }
    // esiFetch 限流时抛的对象自带翻译好的说明
    const text = (error as { message?: string }).message ?? String(error);
    return (error as { __rateLimited?: boolean }).__rateLimited
      ? text
      : i18n.t('waypoint.network', { message: text });
  };

  const send = async ({ targets, append, fallback }: SendRequest) => {
    message.value = '';
    const who = character.value;
    needsLogin.value = !who || !store.hasScope(who.id, SCOPE_WAYPOINT);
    if (needsLogin.value || !who || !targets.length) return;
    sending.value = true;
    let sent = 0;
    try {
      const token = await store.getValidAccessToken(who.id);
      if (!token) {
        needsLogin.value = true;
        return;
      }
      const options = {
        append,
        onProgress: (count: number) => {
          sent = count;
          message.value = i18n.t('waypoint.progress', { sent, total: targets.length });
        },
      };
      const status = await sendWaypoints(token, targets, options).catch((error: unknown) => {
        const refused = error instanceof WaypointError && waypointFailure(error.status) === 'other';
        if (!refused || fallback === undefined) throw error;
        return sendWaypoints(token, [fallback], options);
      });
      message.value = i18n.t('waypoint.done', { count: targets.length, name: who.name, status });
    } catch (error) {
      if (error instanceof WaypointError && waypointFailure(error.status) === 'auth') {
        needsLogin.value = true;
      }
      message.value = i18n.t('waypoint.failed', { sent, reason: reasonOf(error) });
    } finally {
      sending.value = false;
    }
  };

  return { sending, needsLogin, message, scope, character, send };
}
