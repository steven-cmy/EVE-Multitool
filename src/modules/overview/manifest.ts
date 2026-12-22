import { ListDetails } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'overview',
  routes,
  nav: [
    {
      route: 'overview',
      order: 120,
      icon: ListDetails,
      group: 'combat',
      title: 'overview.title',
      card: { title: 'home.cards.overview.title', desc: 'home.cards.overview.desc' },
    },
  ],
});
