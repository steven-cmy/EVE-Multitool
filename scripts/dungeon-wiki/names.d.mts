interface Context {
  size?: string;
  factions?: string[];
}
interface Names {
  find(name: string, context?: Context): number[] | undefined;
  near(name: string, context?: Context): number[] | undefined;
}
export function createNames(types: [id: number, name: string, group: string][]): Names;
export function resolveNames(
  text: string,
  names: Names,
  context?: Context,
): { kinds: number[][]; more: boolean; missed: string[] };
