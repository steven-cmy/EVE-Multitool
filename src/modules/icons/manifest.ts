import { Photo } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'icons',
  routes,
  nav: [
    {
      route: 'icons',
      order: 150,
      icon: Photo,
      group: 'reference',
      title: 'icons.title',
      card: { title: 'home.cards.icons.title', desc: 'home.cards.icons.desc' },
    },
  ],
});
