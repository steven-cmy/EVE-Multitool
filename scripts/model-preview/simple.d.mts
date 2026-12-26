import type { HullArea } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

export function lowPath(file: string): string;
export function simpleAreas(
  hull: Source,
  faction: Source,
  materials: Record<string, Source>,
): HullArea[];
export function buildSimple(
  graphic: Source,
  tools: {
    read: (name: string) => Promise<Uint8Array | undefined>;
    has: (name: string) => Promise<boolean>;
    decodeBlack: (body: Uint8Array) => Source;
    decodeGeometry: (body: Uint8Array) => { data: Uint8Array; info: unknown };
  },
): Promise<{ json: { areas: HullArea[]; geometry: unknown }; data: Uint8Array }>;
