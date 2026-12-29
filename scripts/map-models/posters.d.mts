export function unrollPosters(
  tree: object,
  load: (path: string) => Promise<object | undefined>,
): Promise<string[][]>;
