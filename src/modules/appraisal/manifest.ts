import { Receipt } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import { on } from '@/core/events/bus';
import { setPendingAppraisal } from '@/shared/appraisalQueue';
import routes from './routes';

export default defineModule({
  id: 'appraisal',
  optional: true,
  routes,
  // 别的模块把物品送来估价：先放进待估价队列，再跳到估价页
  setup: ({ router }) => {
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
      eveIcon: 40520,
      icon: Receipt,
      group: 'appraisal',
      title: 'appraisal.title',
      card: { title: 'home.cards.appraisal.title', desc: 'home.cards.appraisal.desc' },
    },
  ],
});
