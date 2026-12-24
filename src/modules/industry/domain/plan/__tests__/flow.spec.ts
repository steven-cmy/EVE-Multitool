import { describe, expect, it } from 'vitest';
import { buildPlanFlow, layoutPlanFlow, oreKey, REFINERY, relatedFlowNodes, stackCards } from '../flow';
import type { RefiningMix, RefiningOre } from '../refining';
import { resolvePlan } from '../resolve';
import { T, fakeBook, fakeEnv } from './world';

const plan = resolvePlan({ book: fakeBook(), env: fakeEnv(), overrides: {}, targets: [{ typeID: T.ship, quantity: 10 }] });
const geometry = { cardWidth: 200, cardHeight: 100, choiceHeight: 70, compactHeight: 40, gapX: 50, gapY: 10, headerHeight: 24 };

describe('buildPlanFlow', () => {
  it('成品在最右列，材料在使用者左边，每个物品只有一个节点', () => {
    const flow = buildPlanFlow(plan, new Set());
    const ids = flow.columns.flatMap((col) => col.nodes.map((entry) => entry.typeID));
    expect(new Set(ids).size).toBe(ids.length);
    const last = flow.columns[flow.columns.length - 1]!;
    expect(last.nodes.map((entry) => entry.typeID)).toEqual([T.ship]);
    expect(last.hasTarget).toBe(true);
    const first = flow.columns[0]!;
    expect(first.nodes.every((entry) => !entry.expanded)).toBe(true);
    // 每条连线都从低列指向高列
    const column = new Map(flow.columns.flatMap((col) => col.nodes.map((entry) => [entry.typeID, col.index] as const)));
    for (const edge of flow.edges) expect(column.get(edge.from)!).toBeLessThan(column.get(edge.to)!);
  });

  it('连线数量等于节点材料，被多处用到的物品汇入多条线', () => {
    const flow = buildPlanFlow(plan, new Set());
    const ship = plan.nodes.get(T.ship)!;
    for (const material of ship.materials) {
      const edge = flow.edges.find((e) => e.from === material.typeID && e.to === T.ship);
      expect(edge?.quantity).toBe(material.quantity);
    }
    const intoComponent = flow.edges.filter((e) => e.from === T.component);
    expect(intoComponent.length).toBeGreaterThanOrEqual(2);
  });

  it('全部买的时候只有一层材料；选了自己造的才往左再展开一列', () => {
    const input = { book: fakeBook(), env: fakeEnv(), targets: [{ typeID: T.ship, quantity: 10 }], autoMethod: (id: number) => (id === T.ship ? 'build' : 'buy') as 'build' | 'buy' };
    const bought = buildPlanFlow(resolvePlan({ ...input, overrides: {} }), new Set());
    expect(bought.columns.map((col) => col.nodes.length)).toEqual([3, 1]);
    const made = buildPlanFlow(resolvePlan({ ...input, overrides: { [T.widget]: 'build' } }), new Set());
    expect(made.columns).toHaveLength(3);
    // 三钛两处都用：排在两个使用者的左边，标出用到的次数
    const trit = made.columns[0]!.nodes.find((entry) => entry.typeID === T.trit)!;
    expect(trit.uses).toBe(2);
    expect(made.columns[1]!.nodes.map((entry) => entry.typeID)).toEqual([T.widget]);
  });

  it('折叠成品后只剩它自己', () => {
    const flow = buildPlanFlow(plan, new Set([T.ship]));
    expect(flow.columns).toHaveLength(1);
    expect(flow.columns[0]!.nodes).toHaveLength(1);
    expect(flow.edges).toHaveLength(0);
    expect(flow.columns[0]!.nodes[0]).toMatchObject({ expandable: true, expanded: false });
  });

  it('折叠中间品只隐藏只经由它可达的上游', () => {
    const full = buildPlanFlow(plan, new Set());
    const folded = buildPlanFlow(plan, new Set([T.component]));
    const count = (flow: typeof full) => flow.columns.reduce((sum, col) => sum + col.nodes.length, 0);
    expect(count(folded)).toBeLessThan(count(full));
    expect(folded.edges.some((e) => e.to === T.component)).toBe(false);
  });

  it('布局：列 x 递增，连线端点落在卡片边缘，点选能取到整条链', () => {
    const flow = buildPlanFlow(plan, new Set());
    const layout = layoutPlanFlow(flow, geometry);
    expect(layout.width).toBe(flow.columns.length * 200 + (flow.columns.length - 1) * 50);
    const ship = layout.nodes.get(T.ship)!;
    expect(ship.x).toBe((flow.columns.length - 1) * 250);
    const edge = layout.edges.find((e) => e.to === T.ship)!;
    const from = layout.nodes.get(edge.from)!;
    expect(edge.path.startsWith(`M${from.x + 200} ${from.y + from.h / 2}`)).toBe(true);
    expect(edge.path.endsWith(`${ship.x} ${ship.y + ship.h / 2}`)).toBe(true);
    // 没有配方的叶子用矮卡
    const leaf = flow.columns[0]!.nodes.find((entry) => !entry.node?.recipe);
    expect(layout.nodes.get(leaf!.typeID)!.h).toBe(40);
    expect(ship.h).toBe(100);
    const related = relatedFlowNodes(flow.edges, T.ship);
    expect(related.size).toBe(flow.columns.reduce((sum, col) => sum + col.nodes.length, 0));
  });
});

describe('stackCards', () => {
  it('不冲突的留在想要的位置，冲突的整体居中且不重叠', () => {
    expect(stackCards([{ center: 50, height: 20 }, { center: 200, height: 20 }], 10)).toEqual([40, 190]);
    expect(stackCards([{ center: 50, height: 20 }, { center: 50, height: 20 }, { center: 50, height: 20 }], 10)).toEqual([10, 40, 70]);
  });

  it('同一列的卡片不重叠', () => {
    const flow = buildPlanFlow(plan, new Set());
    const layout = layoutPlanFlow(flow, geometry);
    for (const col of flow.columns) {
      const boxes = col.nodes.map((entry) => layout.nodes.get(entry.typeID)!);
      boxes.slice(1).forEach((box, index) => expect(box.y).toBeGreaterThanOrEqual(boxes[index]!.y + boxes[index]!.h + 9));
    }
    expect(Math.min(...[...layout.nodes.values()].map((box) => box.y))).toBe(24);
  });
});

describe('精炼来源', () => {
  const ore = (typeID: number): RefiningOre => ({ typeID, portions: 1, quantity: 100, owned: 0, yieldRatio: 1, unitPrice: 1, cost: 100, mined: false, seconds: 0 });
  const mineral = (typeID: number, used: number, left = 0) => [typeID, { typeID, need: used, refined: used + left, used, left, unitCost: 1, unitFreight: 0 }] as const;
  const mix: RefiningMix = { place: 1, ores: [ore(9001), ore(9002)], minerals: new Map([mineral(T.trit, 50), mineral(T.pye, 20, 5), mineral(999, 0, 7)]), oreCost: 200, tax: 0, total: 200, direct: 300, mineSeconds: 0 };
  const cardsOf = (flow: ReturnType<typeof buildPlanFlow>) => flow.columns.flatMap((col) => col.nodes);

  it('整份计划只有一个精炼节点，连到用得上的材料；矿在最左边', () => {
    const flow = buildPlanFlow(plan, new Set(), mix);
    const cards = cardsOf(flow);
    expect(cards.filter((entry) => entry.kind === 'refine')).toHaveLength(1);
    expect(flow.edges.filter((edge) => edge.from === REFINERY)).toEqual([
      { from: REFINERY, to: T.trit, quantity: 50 },
      { from: REFINERY, to: T.pye, quantity: 20 },
    ]);
    expect(flow.columns[0]!.nodes.map((entry) => entry.typeID)).toEqual([oreKey(9001), oreKey(9002)]);
    const column = new Map(cards.map((entry) => [entry.typeID, entry.column]));
    for (const edge of flow.edges) expect(column.get(edge.from)!).toBeLessThan(column.get(edge.to)!);
    expect(layoutPlanFlow(flow, geometry).edges).toHaveLength(flow.edges.length);
  });

  it('没有搭配时和原来一样；收起精炼只藏矿；材料都收起来时不画', () => {
    expect(buildPlanFlow(plan, new Set(), undefined)).toEqual(buildPlanFlow(plan, new Set()));
    const folded = cardsOf(buildPlanFlow(plan, new Set([REFINERY]), mix));
    expect(folded.some((entry) => entry.kind === 'ore')).toBe(false);
    expect(folded.find((entry) => entry.kind === 'refine')).toMatchObject({ expandable: true, expanded: false });
    expect(cardsOf(buildPlanFlow(plan, new Set([T.ship]), mix))).toHaveLength(1);
  });
});
