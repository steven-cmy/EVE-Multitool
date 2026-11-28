import { describe, expect, it } from 'vitest';
import { buildTree, type TreeBlueprint } from '../buildTree';

const bp = (partial: Partial<TreeBlueprint> & Pick<TreeBlueprint, 'productTypeID'>): TreeBlueprint => ({
  blueprintTypeID: partial.productTypeID * 10,
  activity: 'manufacturing',
  outputQuantity: 1,
  materials: [],
  timeSeconds: 0,
  ...partial,
});

describe('buildTree（I3 多级制造树）', () => {
  it('三层假数据：全部自造成本 = 手算的叶子成本', () => {
    // A ← 2×B；B ← 3×C；C 无蓝图（买，10 ISK）
    const blueprints = new Map<number, TreeBlueprint[]>([
      [1000, [bp({ productTypeID: 1000, outputQuantity: 1, materials: [{ typeID: 2000, quantity: 2 }] })]],
      [2000, [bp({ productTypeID: 2000, outputQuantity: 1, materials: [{ typeID: 3000, quantity: 3 }] })]],
    ]);
    const prices = new Map<number, number>([
      [1000, 100],
      [2000, 50],
      [3000, 10],
    ]);

    const result = buildTree({ rootTypeID: 1000, runs: 1, blueprints, prices, me: 0 });
    // 1 个 A → 2 个 B → 6 个 C → 6 × 10 = 60
    expect(result.totalCost).toBe(60);
    expect(result.purchases).toHaveLength(1);
    expect(result.purchases[0]).toMatchObject({ typeID: 3000, quantity: 6, cost: 60 });
  });

  it('全部买：根节点是叶子，成本 = 数量 × 单价', () => {
    const blueprints = new Map<number, TreeBlueprint[]>([
      [1000, [bp({ productTypeID: 1000, materials: [{ typeID: 2000, quantity: 2 }] })]],
    ]);
    const result = buildTree({
      rootTypeID: 1000,
      runs: 2,
      blueprints,
      prices: new Map([[1000, 100]]),
      selection: new Map([[1000, 'buy']]),
    });
    expect(result.root.leaf).toBe(true);
    expect(result.totalCost).toBe(200);
  });

  it('中间产物有剩余：多余数量单独显示，不抵扣', () => {
    // 每次产出 10 个，需要 3 个 → runs=1，produced=10，多余 7
    const blueprints = new Map<number, TreeBlueprint[]>([
      [1000, [bp({ productTypeID: 1000, outputQuantity: 10, materials: [{ typeID: 3000, quantity: 1 }] })]],
    ]);
    const result = buildTree({
      rootTypeID: 1000,
      runs: 3,
      blueprints,
      prices: new Map([[3000, 10]]),
      me: 0,
    });
    expect(result.root.runs).toBe(1);
    expect(result.root.produced).toBe(10);
    expect(result.root.extra).toBe(7);
  });

  it('成环数据不会死循环', () => {
    const blueprints = new Map<number, TreeBlueprint[]>([
      [1000, [bp({ productTypeID: 1000, materials: [{ typeID: 2000, quantity: 1 }] })]],
      [2000, [bp({ productTypeID: 2000, materials: [{ typeID: 1000, quantity: 1 }] })]],
    ]);
    const result = buildTree({
      rootTypeID: 1000,
      runs: 1,
      blueprints,
      prices: new Map([
        [1000, 5],
        [2000, 7],
      ]),
    });
    // 1000 → 2000 → 1000 已被 visited 拦住，最后一层按价格买
    expect(result.root.children).toHaveLength(1);
    expect(result.totalCost).toBeGreaterThan(0);
  });

  it('在指定节点强制购买', () => {
    const blueprints = new Map<number, TreeBlueprint[]>([
      [1000, [bp({ productTypeID: 1000, materials: [{ typeID: 2000, quantity: 2 }] })]],
      [2000, [bp({ productTypeID: 2000, materials: [{ typeID: 3000, quantity: 3 }] })]],
    ]);
    const result = buildTree({
      rootTypeID: 1000,
      runs: 1,
      blueprints,
      prices: new Map([
        [2000, 50],
        [3000, 10],
      ]),
      selection: new Map([[2000, 'buy']]),
      me: 0,
    });
    expect(result.purchases).toHaveLength(1);
    expect(result.purchases[0]).toMatchObject({ typeID: 2000, quantity: 2, cost: 100 });
  });

  it('ME10 与 ME0 的材料数量不同', () => {
    const blueprints = new Map<number, TreeBlueprint[]>([
      [1000, [bp({ productTypeID: 1000, materials: [{ typeID: 3000, quantity: 100 }] })]],
    ]);
    const me0 = buildTree({
      rootTypeID: 1000,
      runs: 1,
      blueprints,
      prices: new Map([[3000, 1]]),
      me: 0,
    });
    const me10 = buildTree({
      rootTypeID: 1000,
      runs: 1,
      blueprints,
      prices: new Map([[3000, 1]]),
      me: 10,
    });
    expect(me0.totalCost).toBe(100);
    expect(me10.totalCost).toBe(90);
  });
});
