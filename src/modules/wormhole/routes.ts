import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/wormhole',
    component: () => import('./ui/SystemsView.vue'),
    name: 'wormhole',
  },
  {
    path: '/wormhole/types',
    component: () => import('./ui/TypesView.vue'),
    name: 'wormhole-types',
  },
  {
    // 按外观判断虫洞通往哪里
    path: '/wormhole/identify',
    component: () => import('./ui/IdentifyView.vue'),
    name: 'wormhole-identify',
  },
  {
    // 虫洞代码，如 H296
    path: '/wormhole/types/:code',
    component: () => import('./ui/TypeView.vue'),
    name: 'wormhole-type',
    props: true,
  },
  {
    // 星系 ID 或英文名（J100820）都认
    path: '/wormhole/system/:system',
    component: () => import('./ui/SystemView.vue'),
    name: 'wormhole-system',
    props: true,
  },
];

export default routes;
