import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/battle-report',
    component: () => import('../views/BattleReportView.vue'),
    name: 'battle-report',
  },
];

export default routes;
