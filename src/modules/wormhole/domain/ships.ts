/** 单次质量上限 → 能过的最大船型（按未加装附加护盾、推进器的常见质量粗分） */
export type ShipSize = 'small' | 'medium' | 'large' | 'freighter' | 'capital';

export const shipSize = (jumpMass: number): ShipSize =>
  jumpMass <= 5_000_000
    ? 'small'
    : jumpMass <= 62_000_000
      ? 'medium'
      : jumpMass <= 410_000_000
        ? 'large'
        : jumpMass <= 1_000_000_000
          ? 'freighter'
          : 'capital';
