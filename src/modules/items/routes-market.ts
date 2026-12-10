export default [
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
];
