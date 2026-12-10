import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/rdf',
    component: () => import('./ui/RDFView.vue'),
    props: true,
    name: 'rdf',
  },
];

export default routes;
