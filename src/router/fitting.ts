export default [
  {
    path: '/fitting',
    name: 'fitting',
    component: () => import('../views/FittingView.vue'),
  },
  // 旧的编辑器已经并进装配窗口
  { path: '/fitting/editor', redirect: { name: 'fitting' } },
];
