interface Page {
  title: string;
  names: readonly string[];
  text: string;
}
export function plainName(title: string): string;
export function readEscalations(text: string): { to: string[]; from: string[] };
export function linkEscalations<P extends Page>(
  pages: readonly P[],
  known: ReadonlyMap<string, string>,
): { from: string; to: string; pages: P[]; both: boolean }[];
