import type { Chosen } from '../../src/modules/items/ui/preview/decoder';
import type { ModelSource } from '../../src/modules/items/ui/preview/modelApi';

type Source = Record<string, unknown>;

/** 建筑的船体配方叠上它的状态配方 */
export function withState(hull: Source, state: Source): Source;

/** 配方写的贴图在客户端里的路径，没有时是 undefined */
export function findTexture(
  file: string,
  has: (name: string) => Promise<boolean>,
): Promise<string | undefined>;

/** 配方里写到的全部客户端文件 */
export function filesIn(value: unknown, found?: Set<string>): string[];

export function createAssembler(tools: {
  read: (name: string) => Promise<Uint8Array | undefined>;
  has: (name: string) => Promise<boolean>;
  onMissing?: (file: string) => void;
}): {
  files(model: ModelSource, chosen?: Chosen): Promise<string[]>;
  effects(model: ModelSource, chosen?: Chosen): Promise<object>;
  build(model: ModelSource, chosen?: Chosen): Promise<{ json: object; data: Uint8Array }>;
  turret(
    model: ModelSource,
    ship: ModelSource,
    chosen?: Chosen,
  ): Promise<{ json: object; data: Uint8Array }>;
  defaultParts(model: ModelSource): Promise<number[]>;
};
