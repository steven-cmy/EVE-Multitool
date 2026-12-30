import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    // 带星系 ID 时在这个星系里面；?select=<天体 ID> 选中一个实体，?ref=<天体 ID> 是测距起点
    path: '/map/:inside(\\d+)?',
    name: 'map',
    component: () => import('./ui/MapView.vue'),
  },
];

export default routes;
