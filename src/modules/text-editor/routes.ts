import type { RouteRecordRaw } from 'vue-router';

const routes: RouteRecordRaw[] = [
  {
    path: '/text-editor',
    name: 'text-editor',
    component: () => import('./ui/TextEditorView.vue'),
  },
];

export default routes;
