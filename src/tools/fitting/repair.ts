export type RepairLayer = 'shield' | 'armor' | 'hull' | 'passiveShield';

/** 维修栏默认显示哪一层：维修量最大的主动维修；没有主动维修时显示护盾回充 */
export function dominantRepairLayer(
  repairs: Record<Exclude<RepairLayer, 'passiveShield'>, { hp: number }>,
): RepairLayer {
  let best: RepairLayer = 'passiveShield';
  let rate = 0;
  for (const layer of ['shield', 'armor', 'hull'] as const) {
    if (repairs[layer].hp > rate) {
      best = layer;
      rate = repairs[layer].hp;
    }
  }
  return best;
}
