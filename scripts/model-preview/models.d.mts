import type { Localized } from '../../src/core/sde/types';

type Row = Record<string, unknown>;

export function buildModels(tables: Record<'types' | 'groups' | 'graphics', Row[]>): Map<
  number,
  {
    hull: string;
    faction: string;
    race: string;
    set?: number;
    backdrop: string;
    name: Localized;
    slots?: { name: Localized; options: { id: number; variant: number; name: Localized }[] }[];
  }
>;
