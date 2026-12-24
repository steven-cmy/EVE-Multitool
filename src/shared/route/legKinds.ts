/** 路线的每一段怎么走：过星门还是跳跃（纯函数） */
export type LegKind = 'gate' | 'jump';

/** 途经点或终点改了以后，每一段的走法跟着星系走；新加的点和它后面那一段一样 */
export function keepKinds(
  before: readonly number[],
  kinds: readonly LegKind[],
  after: readonly number[],
): LegKind[] {
  const last = kinds[kinds.length - 1] ?? 'gate';
  const known = new Map(before.slice(1).map((id, index) => [id, kinds[index] ?? 'gate']));
  const out: LegKind[] = [];
  for (let i = after.length - 1; i > 0; i--) {
    out.unshift(known.get(after[i]!) ?? (i === after.length - 1 ? last : out[0]!));
  }
  return out;
}

/** 每段一个字母；全是过门时不写 */
export const kindsText = (kinds: readonly LegKind[]): string =>
  kinds.includes('jump') ? kinds.map((kind) => kind[0]).join('') : '';

/** 没写或长度对不上时，每段都用 fallback */
export const parseKinds = (text: string, legs: number, fallback: LegKind): LegKind[] =>
  Array.from({ length: legs }, (_, index) =>
    text.length === legs ? (text[index] === 'j' ? 'jump' : 'gate') : fallback,
  );
