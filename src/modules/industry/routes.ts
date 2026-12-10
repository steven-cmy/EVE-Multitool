import type { RouteRecordRaw } from 'vue-router';

/** 旧的独立页面已并入工业页：保留路径和路由名，带着原来的查询参数重定向到 /industry */
const activityRedirect = (path: string, name: string, activity: string): RouteRecordRaw => ({
  path,
  name,
  redirect: (to) => ({ name: 'industry', query: { ...to.query, activity } }),
});

const routes: RouteRecordRaw[] = [
  {
    path: '/industry',
    name: 'industry',
    component: () => import('./ui/IndustryView.vue'),
  },
  {
    path: '/industry/plan',
    component: () => import('./ui/IndustryPlanView.vue'),
    name: 'industry-plan',
  },
  activityRedirect('/research', 'research', 'research'),
  activityRedirect('/copying', 'copying', 'copying'),
  activityRedirect('/invention', 'invention', 'invention'),
  activityRedirect('/reverse-engineering', 'reverse-engineering', 'reverse'),
  activityRedirect('/reaction', 'reaction', 'reaction'),
];

export default routes;
