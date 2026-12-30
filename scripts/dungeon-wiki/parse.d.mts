export type Trigger = string | { said: string };
export interface Drop {
  said: string;
  sure?: boolean;
  task?: boolean;
}
export interface Row {
  size?: string;
  rank?: string;
  friend?: boolean;
  thing?: string;
  name: string;
  count?: [number, number | null];
  trigger?: Trigger;
  note?: string;
  drops: Drop[];
  point?: string;
}
export interface PageGroup {
  /** 各级标题 */
  path: string[];
  caption: string;
  part: string;
  rows: Row[];
}
export function readCount(text: string): [number, number | null] | undefined;
export function readLabel(label: string): Record<string, unknown>;
export function readTrigger(text: string): Trigger | undefined;
export function readDrops(text: string): Drop[];
export function readPage(
  text: string,
  sleepers?: ReadonlyMap<string, string>,
): { groups: PageGroup[]; problems: [kind: string, said: string][] };
