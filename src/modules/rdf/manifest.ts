import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'rdf',
  routes,
  nav: [
    {
      route: 'rdf',
      order: 90,
      icon: 'drones',
      section: 'battle',
      group: 'combat',
      title: 'rdf.title',
      card: { title: 'home.cards.rdf.title', desc: 'home.cards.rdf.desc' },
    },
  ],
});
