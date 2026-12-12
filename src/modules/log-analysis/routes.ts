import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/log-analysis',
    component: () => import('./ui/LogAnalysisView.vue'),
    name: 'log-analysis',
  },
  // 旧地址：实时统计和团队面板现在是日志分析页里的标签（小程序的配对链接仍指向 /log-live，保留片段）
  {
    path: '/log-live',
    name: 'log-live',
    redirect: (to) => ({ name: 'log-analysis', query: { ...to.query, tab: 'live' }, hash: to.hash }),
  },
  {
    path: '/log-room',
    name: 'log-room',
    redirect: (to) => ({ name: 'log-analysis', query: { ...to.query, tab: 'room' }, hash: to.hash }),
  },
];

export default routes;
