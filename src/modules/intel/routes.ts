import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    // 参数是角色 ID；名字在页面里换成 ID 后跳到这里
    path: '/intel/:id(\\d+)?',
    component: () => import('./ui/IntelView.vue'),
    name: 'intel',
  },
  {
    path: '/intel/corporation/:id(\\d+)',
    component: () => import('./ui/IntelGroupView.vue'),
    name: 'intel-corporation',
  },
  {
    path: '/intel/alliance/:id(\\d+)',
    component: () => import('./ui/IntelGroupView.vue'),
    name: 'intel-alliance',
  },
  ...(['character', 'corporation', 'alliance'] as const).map(
    (kind): RouteRecordRaw => ({
      path: `/intel/${kind}/:id(\\d+)/ship/:type(\\d+)`,
      component: () => import('./ui/IntelShipView.vue'),
      name: `intel-${kind}-ship`,
    }),
  ),
];

export default routes;
