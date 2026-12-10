import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/market',
    name: 'market',
    component: () => import('./ui/MarketView.vue'),
  },
  {
    path: '/market/:marketgroupid',
    name: 'market-group',
    props: true,
    component: () => import('./ui/MarketView.vue'),
  },
  {
    path: '/category',
    component: () => import('./ui/CategoryView.vue'),
    props: true,
    name: 'categories',
    children: [
      {
        path: ':categoryid',
        component: () => import('./ui/CategoryView.vue'),
        props: true,
        name: 'category',
      },
    ],
  },
  {
    path: '/group/:groupid',
    component: () => import('./ui/GroupView.vue'),
    props: true,
    name: 'group',
  },
  {
    path: '/type/:typeid',
    component: () => import('./ui/TypeView.vue'),
    props: true,
    name: 'types-showinfo',
  },
];

export default routes;
