export default [
  {
    path: '/fitting',
    name: 'fitting',
    component: () => import('../views/FittingView.vue'),
  },
  {
    path: '/fitting/editor',
    name: 'fitting-editor',
    component: () => import('../views/FittingEditorView.vue'),
  },
];
