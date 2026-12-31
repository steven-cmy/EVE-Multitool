import { defineModule } from '@/core/modules/manifest';
import routes from './routes';

export default defineModule({
  id: 'text-editor',
  routes,
  nav: [
    {
      route: 'text-editor',
      order: 125,
      icon: 'notepad',
      section: 'setup',
      group: 'combat',
      title: 'textEditor.title',
      card: { title: 'home.cards.textEditor.title', desc: 'home.cards.textEditor.desc' },
    },
  ],
});
