export default [
  {
    path: '/market',
    name: 'market',
    component: () => import('../views/MarketView.vue'),
  },
  {
    path: '/market/:marketgroupid',
    name: 'market-group',
    props: true,
    component: () => import('../views/MarketView.vue'),
  },
];
