import type { Localized } from '../../src/core/sde/types';

type Row = Record<string, unknown>;

export function turretFile(file?: string): string | undefined;
export function buildModels(tables: Record<'types' | 'groups' | 'graphics', Row[]>): Map<
  number,
  {
    hull: string;
    turret?: string;
    missile?: string;
    faction: string;
    race: string;
    set?: number;
    backdrop: string;
    name: Localized;
    /** 能跃迁 */
    warps?: boolean;
    npc?: boolean;
    slots?: { name: Localized; options: { id: number; variant: number; name: Localized }[] }[];
  }
>;
