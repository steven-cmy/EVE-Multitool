import type { Chosen } from '../../src/modules/items/ui/preview/decoder';
import type { ModelSource } from '../../src/modules/items/ui/preview/modelApi';

export function createAssembler(tools: {
  read: (name: string) => Promise<Uint8Array | undefined>;
  has: (name: string) => Promise<boolean>;
  onMissing?: (file: string) => void;
}): {
  files(model: ModelSource, chosen?: Chosen): Promise<string[]>;
  build(model: ModelSource, chosen?: Chosen): Promise<{ json: object; data: Uint8Array }>;
  turret(
    model: ModelSource,
    ship: ModelSource,
    chosen?: Chosen,
  ): Promise<{ json: object; data: Uint8Array }>;
  defaultParts(model: ModelSource): Promise<number[]>;
};
