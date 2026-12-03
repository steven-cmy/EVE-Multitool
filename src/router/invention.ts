import type { RouteRecordRaw } from 'vue-router';

/** 旧的独立页面已并入工业页：保留路径和路由名，带着原来的查询参数重定向到 /industry */
const routes: RouteRecordRaw[] = [
  {
    path: '/invention',
    name: 'invention',
    redirect: (to) => ({ name: 'industry', query: { ...to.query, activity: 'invention' } }),
  },
];

export default routes;
