type Tree = Record<string, unknown>;
interface Place {
  path: string;
  event?: true;
  [key: string]: unknown;
}

export function chooseEvents(
  places: Place[],
  on?: string[],
): { events: string[]; variables: Record<string, number>; disconnected: boolean; places: Place[] };

export function assembleEvent(
  tree: Tree,
  variables: Record<string, number>,
  read: (path: string) => Promise<Tree | undefined>,
): Promise<Tree>;
