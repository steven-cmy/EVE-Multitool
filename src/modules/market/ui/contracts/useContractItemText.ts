import { useI18n } from 'vue-i18n';
import type { ContractItem } from '@/core/backend/contracts';
import { useMarketFormat } from '../analysis/format';

/** 合同里一样物品的补充说明：副本的流程数、ME / TE，突变装备；没有可说的是空串 */
export function useContractItemText() {
  const i18n = useI18n();
  const { int } = useMarketFormat();

  const itemText = (item: ContractItem): string => {
    const parts: string[] = [];
    if (item.isCopy) parts.push(i18n.t('market.orderList.contract.copy'));
    if (typeof item.runs === 'number') {
      parts.push(i18n.t('market.orderList.contract.runs', { runs: int(item.runs) }));
    }
    if (typeof item.me === 'number' && typeof item.te === 'number') {
      parts.push(`ME ${item.me} / TE ${item.te}`);
    }
    if (item.dynamic) parts.push(i18n.t('market.contracts.mutated'));
    return parts.join(' · ');
  };

  return { itemText };
}
