import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/log-analysis',
    component: () => import('./ui/LogAnalysisView.vue'),
    name: 'log-analysis',
  },
];

export default routes;
