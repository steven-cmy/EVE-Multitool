import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/reaction',
    component: () => import('../views/ReactionView.vue'),
    name: 'reaction',
  },
];

export default routes;
