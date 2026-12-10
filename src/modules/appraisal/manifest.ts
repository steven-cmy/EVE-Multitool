import { Receipt } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'appraisal',
  routes,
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
