/** 装满一个装备的弹药发数：容量 ÷ 单发体积，向下取整；缺数据或装不下返回 undefined */
export const fullLoadCount = (capacity?: number, volume?: number): number | undefined => {
  if (!capacity || !volume || capacity <= 0 || volume <= 0) {
    return undefined;
  }
  const count = Math.floor(capacity / volume + 1e-9);
  return count > 0 ? count : undefined;
};
