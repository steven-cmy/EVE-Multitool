import { ref, watch } from 'vue';

/** 属性面板里点数值切换的单位，刷新后保持 */
const remembered = <T extends string>(key: string, options: readonly [T, T]) => {
  const read = (): T => {
    try {
      return options.find((option) => option === localStorage.getItem(key)) ?? options[0];
    } catch {
      return options[0];
    }
  };
  const unit = ref(read());
  watch(unit, (value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      // 忽略存储失败
    }
  });
  return {
    unit,
    toggle: () => {
      unit.value = unit.value === options[0] ? options[1] : options[0];
    },
  };
};

/** 防御一栏全部按有效值（计入各层抗性）还是原始值显示 */
export const defenseUnit = remembered('fitting-defense-unit', ['ehp', 'hp'] as const);
export const massUnit = remembered('fitting-mass-unit', ['t', 'kg'] as const);
