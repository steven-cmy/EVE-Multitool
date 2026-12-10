import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/mining',
    component: () => import('./ui/MiningView.vue'),
    name: 'mining',
  },
  // 采集已并入采矿工具的「气云」页签，旧链接跳过去
  { path: '/harvest', redirect: { name: 'mining', query: { mode: 'gas' } } },
];

export default routes;
