import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'icons',
  routes,
  nav: [
    {
      route: 'icons',
      order: 150,
      icon: 'paint_tool',
      group: 'reference',
      title: 'icons.title',
      card: { title: 'home.cards.icons.title', desc: 'home.cards.icons.desc' },
    },
  ],
});
