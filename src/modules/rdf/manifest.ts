import { Crosshair } from '@vicons/tabler';
import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'rdf',
  optional: true,
  routes,
  nav: [
    {
      route: 'rdf',
      order: 90,
      eveIcon: 3300,
      icon: Crosshair,
      group: 'combat',
      title: 'rdf.title',
      card: { title: 'home.cards.rdf.title', desc: 'home.cards.rdf.desc' },
    },
  ],
});
