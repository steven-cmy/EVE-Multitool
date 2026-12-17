import type { EntityKind } from '../domain/stats';

export const intelRoute = (kind: EntityKind, id: number) => ({
  name: kind === 'character' ? 'intel' : `intel-${kind}`,
  params: { id },
});
