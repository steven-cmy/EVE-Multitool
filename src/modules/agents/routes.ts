import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/agents',
    component: () => import('./ui/AgentsView.vue'),
    name: 'agents',
  },
  {
    // 史诗任务的编号；不写或认不出时显示第一条
    path: '/agents/epic/:arc(\\d+)?',
    component: () => import('./ui/EpicView.vue'),
    name: 'agents-epic',
  },
];

export default routes;
