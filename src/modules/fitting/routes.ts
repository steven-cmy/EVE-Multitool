import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/fitting',
    name: 'fitting',
    component: () => import('./ui/FittingView.vue'),
  },
  // 旧的编辑器已经并进装配窗口
  { path: '/fitting/editor', redirect: { name: 'fitting' } },
];

export default routes;
