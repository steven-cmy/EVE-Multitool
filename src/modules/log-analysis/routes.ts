import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/log-analysis',
    component: () => import('./ui/LogAnalysisView.vue'),
    name: 'log-analysis',
  },
  {
    path: '/log-live',
    component: () => import('./ui/LiveView.vue'),
    name: 'log-live',
  },
  {
    path: '/log-room',
    component: () => import('./ui/RoomView.vue'),
    name: 'log-room',
  },
];

export default routes;
