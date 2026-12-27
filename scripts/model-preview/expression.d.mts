type Terms = Record<string, number | ((...args: number[]) => number)>;

export function evaluate(expression: string, terms: Terms): number;
/** 两个数之间的一个固定值，同一个编号每次一样 */
export function randomFor(
  seed: number,
): Record<
  'randconst' | 'randomConstant' | 'random' | 'randhash',
  (low: number, high: number) => number
>;
