/**
 * 工具注册表：顶栏和首页都从这里生成。
 * 新增工具只在 `tools` 里加一项，它就会出现在所属分组下。
 */
import type { Component } from 'vue';
import {
  BuildingFactory,
  Clock,
  Copy,
  Binary,
  Flask,
  Atom,
  Crosshair,
  Database,
  Diamond,
  Microscope,
  Planet,
  Puzzle,
  Receipt,
  Recycle,
  Rocket,
  Sitemap,
} from '@vicons/tabler';

// 顺序就是顶栏和首页的顺序。menu 分组在顶栏是下拉菜单，其余分组的工具直接排在顶栏（估价单独一项，市场已并入物品浏览器）
export const groups = [
  { id: 'items', menu: false },
  { id: 'appraisal', menu: false },
  { id: 'production', menu: true, title: 'nav.production' },
  { id: 'combat', menu: true, title: 'nav.combat' },
  { id: 'time', menu: false },
] as const;

export type GroupId = (typeof groups)[number]['id'];

/**
 * 工业制造菜单按产业链分段，顺序固定：材料 → 图纸 → 制造 → 计划。
 * 工具没上线就不注册，某一段没有已上线的工具时整段不显示。
 */
export const toolSections = ['materials', 'blueprints', 'manufacturing', 'planning'] as const;
export type ToolSection = (typeof toolSections)[number];

export interface Tool {
  /** 路由名，也是工具的标识 */
  route: string;
  group: GroupId;
  /** 顶栏里的名称 */
  title: string;
  card: { title: string; desc: string };
  icon: Component;
  /** 首页和菜单优先用这个物品的游戏图标；不写或加载失败就用 `icon` */
  eveIcon?: number;
  /** 在所属菜单里属于哪一段；不写表示不分段 */
  section?: ToolSection;
  /** 同属这个工具的子页面路由名，用于高亮 */
  subRoutes?: string[];
}

export const tools: Tool[] = [
  {
    route: 'market',
    eveIcon: 34,
    icon: Database,
    group: 'items',
    title: 'browse.title',
    card: { title: 'home.cards.items.title', desc: 'home.cards.items.desc' },
    subRoutes: ['market-group', 'categories', 'category', 'group', 'types-showinfo'],
  },
  {
    route: 'appraisal',
    eveIcon: 40520,
    icon: Receipt,
    group: 'appraisal',
    title: 'appraisal.title',
    card: { title: 'home.cards.appraisal.title', desc: 'home.cards.appraisal.desc' },
  },
  {
    route: 'mining',
    eveIcon: 22544,
    section: 'materials',
    icon: Diamond,
    group: 'production',
    title: 'mining.title',
    card: { title: 'home.cards.mining.title', desc: 'home.cards.mining.desc' },
  },
  {
    route: 'reprocess',
    eveIcon: 1230,
    section: 'materials',
    icon: Recycle,
    group: 'production',
    title: 'reprocess.title',
    card: { title: 'home.cards.reprocess.title', desc: 'home.cards.reprocess.desc' },
  },
  {
    route: 'pi',
    eveIcon: 2524,
    section: 'materials',
    icon: Planet,
    group: 'production',
    title: 'pi.title',
    card: { title: 'home.cards.pi.title', desc: 'home.cards.pi.desc' },
  },
  {
    route: 'research',
    eveIcon: 3403,
    section: 'blueprints',
    icon: Microscope,
    group: 'production',
    title: 'research.title',
    card: { title: 'home.cards.research.title', desc: 'home.cards.research.desc' },
  },
  {
    route: 'copying',
    eveIcon: 3402,
    section: 'blueprints',
    icon: Copy,
    group: 'production',
    title: 'copying.title',
    card: { title: 'home.cards.copying.title', desc: 'home.cards.copying.desc' },
  },
  {
    route: 'invention',
    eveIcon: 3406,
    section: 'blueprints',
    icon: Flask,
    group: 'production',
    title: 'invention.title',
    card: { title: 'home.cards.invention.title', desc: 'home.cards.invention.desc' },
  },
  {
    route: 'reverse-engineering',
    eveIcon: 3408,
    section: 'blueprints',
    icon: Binary,
    group: 'production',
    title: 'reverse.title',
    card: { title: 'home.cards.reverse.title', desc: 'home.cards.reverse.desc' },
  },
  {
    route: 'reaction',
    eveIcon: 35835,
    section: 'manufacturing',
    icon: Atom,
    group: 'production',
    title: 'reaction.title',
    card: { title: 'home.cards.reaction.title', desc: 'home.cards.reaction.desc' },
  },
  {
    route: 'industry',
    eveIcon: 35825,
    section: 'manufacturing',
    icon: BuildingFactory,
    group: 'production',
    title: 'industry.title',
    card: { title: 'home.cards.industry.title', desc: 'home.cards.industry.desc' },
  },
  {
    route: 'industry-plan',
    section: 'planning',
    icon: Sitemap,
    group: 'production',
    title: 'plan.title',
    card: { title: 'home.cards.plan.title', desc: 'home.cards.plan.desc' },
  },
  {
    route: 'fitting',
    eveIcon: 587,
    icon: Rocket,
    group: 'combat',
    title: 'fitting.title',
    card: { title: 'home.cards.fitting.title', desc: 'home.cards.fitting.desc' },
  },
  {
    route: 'rdf',
    eveIcon: 3300,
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

export interface ToolBlock {
  /** null：不属于任何段，不显示段标题 */
  section: ToolSection | null;
  tools: Tool[];
}

/** 把一组工具按段分块：未分段的在前，其余按 `toolSections` 的固定顺序，空段不出现 */
export const blocksOf = (list: Tool[]): ToolBlock[] => {
  const blocks: ToolBlock[] = [{ section: null, tools: list.filter((tool) => !tool.section) }];
  for (const section of toolSections) {
    blocks.push({ section, tools: list.filter((tool) => tool.section === section) });
  }
  return blocks.filter((block) => block.tools.length > 0);
};

/** 外部站点：不是本站路由，顶栏和首页各给一个入口，在新标签页打开 */
export interface ExternalLink {
  id: string;
  url: string;
  /** 顶栏里的名称 */
  title: string;
  card: { title: string; desc: string };
  icon: Component;
}

export const externalLinks: ExternalLink[] = [
  {
    id: 'fitdle',
    url: 'https://fitdle.itworks.cc/',
    title: 'nav.external.fitdle',
    card: { title: 'home.external.fitdle.title', desc: 'home.external.fitdle.desc' },
    icon: Puzzle,
  },
];
