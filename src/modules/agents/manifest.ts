import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'agents',
  routes,
  nav: [
    {
      route: 'agents',
      order: 135,
      icon: 'agentfinder',
      group: 'navigation',
      title: 'agents.title',
      card: { title: 'home.cards.agents.title', desc: 'home.cards.agents.desc' },
      subRoutes: ['agents-epic'],
    },
  ],
});
