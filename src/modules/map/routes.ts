import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/map',
    component: () => import('./ui/MapView.vue'),
    name: 'map',
  },
  {
    // 不带星系 ID 时打开上次看的星系；?select=<天体 ID> 选中一个实体
    path: '/map/system/:id(\\d+)?',
    component: () => import('./ui/SystemMapView.vue'),
    name: 'system-map',
  },
];

export default routes;
