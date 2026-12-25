import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { openContractWindow, openWindowFailure, OpenWindowError } from '@/core/esi/openWindow';
import { SCOPE_OPEN_WINDOW } from '@/core/esi/scopes';
import { askAuth, useAuth } from '@/core/sso/authPrompt';
import { useTokenStore } from '@/core/sso/TokenStore';

/**
 * 在游戏客户端里打开一份合同（订单列表和合同详情共用）。
 * 缺授权时在标题栏请求授权，不做别的写操作。
 */
/** 授权回来后接着打开；由订单列表处理，它是市场页默认显示的标签 */
export const CONTRACT_RESUME = 'open-contract';

export function useOpenContract() {
  const i18n = useI18n();
  const tokens = useTokenStore();

  const openingId = ref<number>();
  const message = ref('');
  const { ensure } = useAuth();

  const reset = () => (message.value = '');

  const open = async (contractId: number) => {
    message.value = '';
    const character = tokens.activeCharacter;
    const auth = {
      scopes: [SCOPE_OPEN_WINDOW],
      reason: i18n.t('market.auth.contract'),
      resume: { action: CONTRACT_RESUME, payload: contractId },
    };
    if (!ensure(auth) || !character) return;
    openingId.value = contractId;
    try {
      const token = await tokens.getValidAccessToken(character.id);
      if (!token) {
        askAuth({ ...auth, refused: true });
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
        if (kind === 'auth') return askAuth({ ...auth, refused: true });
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

  return { openingId, message, open, reset };
}
