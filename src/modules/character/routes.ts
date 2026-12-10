import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/character',
    name: 'character',
    component: () => import('./ui/CharacterView.vue'),
  },
];

export default routes;
