import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/reprocess',
    name: 'reprocess',
    component: () => import('./ui/ReprocessView.vue'),
  },
];

export default routes;
