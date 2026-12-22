import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { openContractWindow, openWindowFailure, OpenWindowError } from '@/core/esi/openWindow';
import { DEFAULT_SCOPES, SCOPE_OPEN_WINDOW } from '@/core/esi/scopes';
import { useTokenStore } from '@/core/sso/TokenStore';

/**
 * 在游戏客户端里打开一份合同（订单列表和合同详情共用）。
 * 缺授权时只把 `needsLogin` 置真，由界面给登录入口（带 `scope`），不做别的写操作。
 */
export function useOpenContract() {
  const i18n = useI18n();
  const tokens = useTokenStore();

  const openingId = ref<number>();
  const message = ref('');
  const needsLogin = ref(false);
  const scope = computed(() =>
    [...new Set([...(tokens.activeCharacter?.scopes ?? DEFAULT_SCOPES), SCOPE_OPEN_WINDOW])].join(' '),
  );

  const reset = () => {
    message.value = '';
    needsLogin.value = false;
  };

  const open = async (contractId: number) => {
    message.value = '';
    const character = tokens.activeCharacter;
    needsLogin.value = !character || !tokens.hasScope(character.id, SCOPE_OPEN_WINDOW);
    if (needsLogin.value || !character) return;
    openingId.value = contractId;
    try {
      const token = await tokens.getValidAccessToken(character.id);
      if (!token) {
        needsLogin.value = true;
        return;
      }
      const status = await openContractWindow(token, contractId);
      message.value = i18n.t('market.orderList.contract.opened', {
        id: contractId,
        name: character.name,
        status,
      });
    } catch (err) {
      if (err instanceof OpenWindowError) {
        const kind = openWindowFailure(err.status);
        if (kind === 'auth') needsLogin.value = true;
        message.value = i18n.t(`market.orderList.contract.${kind}`, { status: err.status });
      } else {
        // esiFetch 限流时抛的对象自带翻译好的说明
        const text = (err as { message?: string }).message ?? String(err);
        message.value = (err as { __rateLimited?: boolean }).__rateLimited
          ? text
          : i18n.t('market.orderList.contract.network', { message: text });
      }
    } finally {
      openingId.value = undefined;
    }
  };

  return { openingId, message, needsLogin, scope, open, reset };
}
