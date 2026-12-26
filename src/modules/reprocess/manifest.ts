import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'reprocess',
  routes,
  nav: [
    {
      route: 'reprocess',
      order: 40,
      section: 'materials',
      icon: 'reprocess',
      group: 'production',
      title: 'reprocess.title',
      card: { title: 'home.cards.reprocess.title', desc: 'home.cards.reprocess.desc' },
    },
  ],
});
