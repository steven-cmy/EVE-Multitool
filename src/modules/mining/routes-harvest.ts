import type { RouteRecordRaw } from 'vue-router';

// 采集已并入采矿工具的「气云」页签，旧链接跳过去
const routes: RouteRecordRaw[] = [
  { path: '/harvest', redirect: { name: 'mining', query: { mode: 'gas' } } },
];

export default routes;
