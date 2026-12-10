import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/rdf',
    component: () => import('./ui/RDFView.vue'),
    props: true,
    name: 'rdf',
    children: [
      // {
      //   path: ':categoryid',
      //   component: () => import('../items/ui/CategoryView.vue'),
      //   props: true,
      //   name: 'category',
      // },
    ],
  },
  // {
  //   path: '/group/:groupid',
  //   component: () => import('../items/ui/GroupView.vue'),
  //   props: true,
  //   name: 'group',
  // },
  // {
  //   path: '/type/:typeid',
  //   component: () => import('../items/ui/TypeView.vue'),
  //   props: true,
  //   name: 'types-showinfo',
  // },
];

export default routes;
