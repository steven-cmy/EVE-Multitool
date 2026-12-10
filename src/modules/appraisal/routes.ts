import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/appraisal',
    name: 'appraisal',
    component: () => import('./ui/AppraisalView.vue'),
  },
];

export default routes;
