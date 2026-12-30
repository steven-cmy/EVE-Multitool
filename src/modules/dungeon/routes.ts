import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/dungeons',
    component: () => import('./ui/SitesView.vue'),
    name: 'dungeons',
  },
  {
    path: '/dungeons/missions',
    component: () => import('./ui/MissionsView.vue'),
    name: 'dungeons-missions',
  },
  {
    // ?room= 第几间（从 1 数，不写是总览），?mission= 从哪个任务点进来的
    path: '/dungeons/:id(\\d+)',
    component: () => import('./ui/DungeonView.vue'),
    name: 'dungeon',
  },
];

export default routes;
