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
    // 这里不能写 replace：来源页那条浏览记录会被顶掉，就退不回去了
    // 物品页已并入市场页的「详情」标签：旧链接和站内链接都落到 /market/<市场分组>?type=<物品>
    path: '/type/:typeid',
    name: 'types-showinfo',
    component: { render: () => null },
    beforeEnter: async (to) => {
      const typeId = String(to.params.typeid);
      const id = Number(typeId);
      const type = Number.isFinite(id)
        ? await import('@/core/sde').then(({ getType }) => getType(id)).catch(() => undefined)
        : undefined;
      const query = { ...to.query, type: typeId };
      return type?.marketGroupID
        ? { name: 'market-group', params: { marketgroupid: type.marketGroupID }, query }
        : { name: 'market', query };
    },
  },
];

export default routes;
