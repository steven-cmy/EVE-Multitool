import type { ModelParts } from './modelApi';

/** 已装的子系统 → 四个位置各用第几种外形；空着的位置用默认模型的 */
export const partsOf = ({ slots, chosen }: ModelParts, subsystems: number[]): string =>
  slots
    .map(({ options }, i) => {
      const fitted = options.find(({ id }) => subsystems.includes(id));
      return fitted?.variant ?? chosen[i];
    })
    .join('');
