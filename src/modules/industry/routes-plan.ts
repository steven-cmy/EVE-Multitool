import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/industry/plan',
    component: () => import('./ui/IndustryPlanView.vue'),
    name: 'industry-plan',
  },
];

export default routes;
