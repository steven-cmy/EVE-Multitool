import { describe, expect, it } from 'vitest';
import { planChain } from '../chain';
import { buildFlow, layoutFlow, relatedNodes } from '../flow';
import { productsOfTier } from '@/shared/planetary/graph';
import { graph, idOf } from './helpers';

const noTax = { ratePercent: 0, viaCommandCenter: false };
const geometry = { cardWidth: 200, cardHeight: 100, gapX: 60, gapY: 12, headerHeight: 30 };

describe('PI 流程图布局', () => {
  it('P2 Superconductors：P0 在最左、P2 在最右，列数 = 层级数', () => {
    const plan = planChain({ graph, target: idOf('Superconductors'), ratePerHour: 5, prices: new Map(), tax: noTax });
    const flow = buildFlow(plan);
    expect(flow.columns.map((c) => c.tier)).toEqual([0, 1, 2]);
    expect(flow.columns[2]!.nodes.map((n) => n.typeID)).toEqual([idOf('Superconductors')]);
    // 连线数 = 每个自产配方的输入数：P2 有 2 个 P1 输入，两个 P1 各 1 个 P0 输入
    expect(flow.edges).toHaveLength(4);
  });

  it('连线流量与 planChain 的输入需求一致', () => {
    const plan = planChain({ graph, target: idOf('Superconductors'), ratePerHour: 5, prices: new Map(), tax: noTax });
    const flow = buildFlow(plan);
    const water = flow.edges.find((e) => e.from === idOf('Water') && e.to === idOf('Superconductors'))!;
    expect(water.perHour).toBeCloseTo(40);
    const byNode = new Map(plan.nodes.map((n) => [n.typeID, n]));
    for (const node of plan.nodes) {
      if (node.mode !== 'make' || !node.schematic) continue;
      for (const part of node.schematic.inputs) {
        const inflow = flow.edges.filter((e) => e.from === part.typeID).reduce((sum, e) => sum + e.perHour, 0);
        expect(inflow).toBeCloseTo(byNode.get(part.typeID)!.perHour);
      }
    }
  });

  it('选了买的节点不再展开上游，上游无需求的节点不画', () => {
    const target = idOf('Superconductors');
    const water = idOf('Water');
    const plan = planChain({ graph, target, ratePerHour: 5, modes: new Map([[water, 'buy' as const]]), prices: new Map(), tax: noTax });
    const flow = buildFlow(plan);
    const ids = flow.columns.flatMap((c) => c.nodes.map((n) => n.typeID));
    expect(ids).toContain(water);
    expect(flow.edges.some((e) => e.to === water)).toBe(false);
    // 少了 Water 的 P0：1 个 P0 + Plasmoids + Water + 目标 = 4 个节点
    expect(ids).toHaveLength(4);
  });

  it('P4 全链：每个节点只出现一次，且每条边都从低层指向高层', () => {
    const p4 = productsOfTier(graph, 4)[0]!;
    const plan = planChain({ graph, target: p4, ratePerHour: 1, prices: new Map(), tax: noTax });
    const flow = buildFlow(plan);
    const ids = flow.columns.flatMap((c) => c.nodes.map((n) => n.typeID));
    expect(new Set(ids).size).toBe(ids.length);
    const tier = new Map(plan.nodes.map((n) => [n.typeID, n.tier]));
    for (const edge of flow.edges) expect(tier.get(edge.from)!).toBeLessThan(tier.get(edge.to)!);
    expect(flow.columns[flow.columns.length - 1]!.nodes[0]!.typeID).toBe(p4);
  });

  it('布局：每列 x 递增，连线端点落在卡片边缘', () => {
    const plan = planChain({ graph, target: idOf('Superconductors'), ratePerHour: 5, prices: new Map(), tax: noTax });
    const flow = buildFlow(plan);
    const layout = layoutFlow(flow, geometry);
    expect(layout.width).toBe(3 * 200 + 2 * 60);
    const target = layout.nodes.get(idOf('Superconductors'))!;
    expect(target.x).toBe(2 * 260);
    const edge = layout.edges.find((e) => e.to === idOf('Superconductors'))!;
    const from = layout.nodes.get(edge.from)!;
    expect(edge.path.startsWith(`M${from.x + 200} ${from.y + 50}`)).toBe(true);
    expect(edge.path.endsWith(`${target.x} ${target.y + 50}`)).toBe(true);
  });

  it('跨列连线（P1 直接给 P3 用）绕开中间列的卡片', () => {
    const node = (typeID: number) => ({ typeID }) as never;
    const flow = {
      columns: [
        { tier: 1, nodes: [node(1)] },
        { tier: 2, nodes: [node(2), node(3)] },
        { tier: 3, nodes: [node(4)] },
      ],
      edges: [
        { from: 1, to: 2, perHour: 1 },
        { from: 1, to: 4, perHour: 1 },
        { from: 2, to: 4, perHour: 1 },
        { from: 3, to: 4, perHour: 1 },
      ],
    };
    const layout = layoutFlow(flow, geometry);
    const long = layout.edges.find((e) => e.from === 1 && e.to === 4)!;
    const lanes = [...long.path.matchAll(/L[\d.]+ ([\d.]+)/g)].map((m) => Number(m[1]));
    expect(lanes).toHaveLength(1);
    for (const id of [2, 3]) {
      const card = layout.nodes.get(id)!;
      expect(lanes[0]! > card.y && lanes[0]! < card.y + 100).toBe(false);
    }
  });

  it('点选节点：包含全部上下游', () => {
    const plan = planChain({ graph, target: idOf('Superconductors'), ratePerHour: 5, prices: new Map(), tax: noTax });
    const flow = buildFlow(plan);
    const related = relatedNodes(flow.edges, idOf('Water'));
    expect(related.has(idOf('Superconductors'))).toBe(true);
    expect(related.has(idOf('Plasmoids'))).toBe(false);
    expect(related.size).toBe(3);
  });
});
