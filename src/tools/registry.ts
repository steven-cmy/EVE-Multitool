/**
 * 工具注册表：顶栏和首页都从这里生成。
 * 新增工具只在 `tools` 里加一项，它就会出现在所属分组下。
 */
import type { Component } from 'vue';
import {
  BuildingFactory,
  ChartCandle,
  Clock,
  Cloud,
  Crosshair,
  Database,
  Receipt,
  Recycle,
  Rocket,
} from '@vicons/tabler';

// 顺序就是顶栏和首页的顺序。menu 分组在顶栏是下拉菜单，其余分组的工具直接排在顶栏
export const groups = [
  { id: 'items', menu: false },
  { id: 'market', menu: true, title: 'nav.market' },
  { id: 'production', menu: true, title: 'nav.production' },
  { id: 'combat', menu: true, title: 'nav.combat' },
  { id: 'time', menu: false },
] as const;

export type GroupId = (typeof groups)[number]['id'];

export interface Tool {
  /** 路由名，也是工具的标识 */
  route: string;
  group: GroupId;
  /** 顶栏里的名称 */
  title: string;
  card: { title: string; desc: string };
  icon: Component;
  /** 同属这个工具的子页面路由名，用于高亮 */
  subRoutes?: string[];
}

export const tools: Tool[] = [
  {
    route: 'categories',
    icon: Database,
    group: 'items',
    title: 'types.category',
    card: { title: 'home.cards.items.title', desc: 'home.cards.items.desc' },
    subRoutes: ['category', 'group', 'types-showinfo'],
  },
  {
    route: 'market',
    icon: ChartCandle,
    group: 'market',
    title: 'market.title',
    card: { title: 'home.cards.market.title', desc: 'home.cards.market.desc' },
    subRoutes: ['market-group'],
  },
  {
    route: 'appraisal',
    icon: Receipt,
    group: 'market',
    title: 'appraisal.title',
    card: { title: 'home.cards.appraisal.title', desc: 'home.cards.appraisal.desc' },
  },
  {
    route: 'harvest',
    icon: Cloud,
    group: 'production',
    title: 'harvest.title',
    card: { title: 'home.cards.harvest.title', desc: 'home.cards.harvest.desc' },
  },
  {
    route: 'reprocess',
    icon: Recycle,
    group: 'production',
    title: 'reprocess.title',
    card: { title: 'home.cards.reprocess.title', desc: 'home.cards.reprocess.desc' },
  },
  {
    route: 'industry',
    icon: BuildingFactory,
    group: 'production',
    title: 'industry.title',
    card: { title: 'home.cards.industry.title', desc: 'home.cards.industry.desc' },
  },
  {
    route: 'fitting',
    icon: Rocket,
    group: 'combat',
    title: 'fitting.title',
    card: { title: 'home.cards.fitting.title', desc: 'home.cards.fitting.desc' },
  },
  {
    route: 'rdf',
    icon: Crosshair,
    group: 'combat',
    title: 'rdf.title',
    card: { title: 'home.cards.rdf.title', desc: 'home.cards.rdf.desc' },
  },
  {
    route: 'epoch',
    icon: Clock,
    group: 'time',
    title: 'epoch.title',
    card: { title: 'home.cards.epoch.title', desc: 'home.cards.epoch.desc' },
  },
];

export const toolsIn = (group: GroupId) => tools.filter((tool) => tool.group === group);

export const toolForRoute = (name: unknown) =>
  tools.find((tool) => tool.route === name || tool.subRoutes?.includes(name as string));
