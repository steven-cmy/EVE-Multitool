import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { isAuthError, isEsiRequestError } from '@/core/esi/authed';
import { askAuth, useAuth, type AuthRequest } from '@/core/sso/authPrompt';
import { useTokenStore } from '@/core/sso/TokenStore';
import { sendProblem, type SendKind } from '../domain/sendProblem';

/** 授权回来后重新打开对话框（只恢复填过的内容，不会自动发送） */
export const SEND_RESUME = 'text-editor-send';

/** 写进游戏的对话框共用：选角色、要授权、发一次请求并说明结果 */
export function useSend(initialCharacter?: number) {
  const { t } = useI18n();
  const tokens = useTokenStore();
  const { ensure } = useAuth();

  const picked = ref(initialCharacter);
  const characterId = computed({
    get: () =>
      tokens.characters.some(({ id }) => id === picked.value)
        ? picked.value
        : tokens.activeCharacter?.id,
    set: (id) => (picked.value = id),
  });
  const character = computed(() => tokens.characters.find(({ id }) => id === characterId.value));
  const characterOptions = computed(() =>
    tokens.characters.map(({ id, name }) => ({ value: id, label: name })),
  );

  const busy = ref(false);
  const problem = ref('');

  /** 只发一次，失败不重发。成功返回 true */
  async function send(kind: SendKind, auth: AuthRequest, work: () => Promise<unknown>) {
    if (busy.value) return false;
    problem.value = '';
    if (!ensure(auth)) return false;
    busy.value = true;
    try {
      await work();
      return true;
    } catch (error) {
      const { key, params } = sendProblem(kind, error);
      problem.value = t(`textEditor.send.problem.${key}`, { ...params });
      if (isEsiRequestError(error) && isAuthError(error.kind)) askAuth({ ...auth, refused: true });
      return false;
    } finally {
      busy.value = false;
    }
  }

  return { characterId, character, characterOptions, busy, problem, send };
}
