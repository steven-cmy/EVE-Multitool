import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'dungeon',
  routes,
  nav: [
    {
      route: 'dungeons',
      order: 137,
      icon: 'complete_dungeons',
      group: 'navigation',
      title: 'dungeon.title',
      card: { title: 'home.cards.dungeon.title', desc: 'home.cards.dungeon.desc' },
      subRoutes: ['dungeons-missions', 'dungeon'],
    },
  ],
});
