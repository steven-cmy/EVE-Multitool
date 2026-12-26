import { defineModule } from '@/core/modules/manifest';
import { on } from '@/core/events/bus';
import { findTypeByExactName, getType } from '@/core/sde';
import { setPendingAppraisal } from '@/shared/appraisalQueue';
import { registerItemListParser } from '@/shared/itemListParser';
import { parseLines } from './domain/parse';
import { resolveLines } from './domain/resolve';
import routes from './routes';

export default defineModule({
  id: 'appraisal',
  routes,
  // 别的模块把物品送来估价：先放进待估价队列，再跳到估价页
  setup: ({ router }) => {
    // 别的模块（市场快捷栏导入）要解析清单 / 配装时，用估价页同一套多格式解析
    registerItemListParser(async (text) => {
      const { items, unrecognized } = await resolveLines(
        parseLines(text).lines,
        findTypeByExactName,
        getType,
      );
      return {
        entries: items.map((item) => ({ typeId: item.typeID, qty: item.quantity })),
        unrecognized,
      };
    });
    on('items:appraise', ({ items }) => {
      if (items.length === 0) return;
      setPendingAppraisal(items);
      void router.push({ name: 'appraisal' });
    });
  },
  nav: [
    {
      route: 'appraisal',
      order: 20,
      icon: 'marketdeliveries',
      group: 'appraisal',
      title: 'appraisal.title',
      card: { title: 'home.cards.appraisal.title', desc: 'home.cards.appraisal.desc' },
    },
  ],
});
