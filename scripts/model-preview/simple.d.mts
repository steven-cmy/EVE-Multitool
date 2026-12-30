import type { SimpleArea } from '../../src/modules/items/ui/preview/simple/SimpleModels';

type Source = Record<string, unknown>;

export function lowPath(file: string): string;
export function simpleAreas(
  hull: Source,
  faction: Source,
  materials: Record<string, Source>,
): SimpleArea[];
export function buildSimple(
  graphic: Source,
  tools: {
    read: (name: string) => Promise<Uint8Array | undefined>;
    has: (name: string) => Promise<boolean>;
    bytes: (name: string) => Promise<number>;
    decodeBlack: (body: Uint8Array) => Source;
    decodeGeometry: (body: Uint8Array) => { data: Uint8Array; info: unknown };
  },
  roomy?: boolean,
): Promise<{ json: { areas: SimpleArea[]; geometry: unknown }; data: Uint8Array } | undefined>;
