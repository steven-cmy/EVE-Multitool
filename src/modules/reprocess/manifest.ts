import { Recycle } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'reprocess',
  optional: true,
  routes,
  nav: [
    {
      route: 'reprocess',
      order: 40,
      eveIcon: 1230,
      section: 'materials',
      icon: Recycle,
      group: 'production',
      title: 'reprocess.title',
      card: { title: 'home.cards.reprocess.title', desc: 'home.cards.reprocess.desc' },
    },
  ],
});
