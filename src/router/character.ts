import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/character',
    name: 'character',
    component: () => import('../views/CharacterView.vue'),
  },
];

export default routes;
