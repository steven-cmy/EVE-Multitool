export type RepairLayer = 'shield' | 'armor' | 'hull' | 'passiveShield';

/** 维修栏默认显示哪一层：维修量最大的那一种，包括护盾回充；都没有时显示护盾回充 */
export function dominantRepairLayer(
  repairs: Record<RepairLayer, { hp: number; ehp: number }>,
  unit: 'hp' | 'ehp',
): RepairLayer {
  return (['shield', 'armor', 'hull'] as const).reduce<RepairLayer>(
    (best, layer) => (repairs[layer][unit] > repairs[best][unit] ? layer : best),
    'passiveShield',
  );
}
