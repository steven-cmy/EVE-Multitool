import type { LiveInput } from './live.mjs';
import type { ShowPlace } from './shows.mjs';
import type { Chosen } from '../../src/modules/items/ui/preview/decoder';
import type {
  EffectState,
  ModelRecipe,
  ModelSource,
} from '../../src/modules/items/ui/preview/modelApi';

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

/** 相同的可以共用一份算好的特效 */
export function effectKeyOf(
  model: ModelSource,
  recipe: { geometry: string },
  chosen?: Chosen,
): string;

export function createAssembler(tools: {
  read: (name: string) => Promise<Uint8Array | undefined>;
  has: (name: string) => Promise<boolean>;
  onMissing?: (file: string) => void;
  shapesKept?: number;
}): {
  files(model: ModelSource, chosen?: Chosen): Promise<string[]>;
  /** 船体才有；`recipe` 是决定贴图用多大的那几部分 */
  needs(
    model: ModelSource,
    chosen?: Chosen,
  ): Promise<{ files: string[]; recipe: Pick<ModelRecipe, 'areas' | 'decals' | 'pattern'> }>;
  inspect(
    model: ModelSource,
    chosen?: Chosen,
    whole?: boolean,
  ): Promise<{ files: string[]; effects?: object; built?: { json: object; data: Uint8Array } }>;
  build(model: ModelSource, chosen?: Chosen): Promise<{ json: object; data: Uint8Array }>;
  /** 实时运行的特效，不解码模型 */
  live(model: ModelSource, chosen?: Chosen): Promise<LiveInput & { gate: boolean }>;
  /** 按按钮才放的特效，不带船体 */
  show(places: ShowPlace[]): Promise<ModelRecipe['effects']>;
  turret(
    model: ModelSource,
    ship: ModelSource,
    chosen?: Chosen,
  ): Promise<{ json: object; data: Uint8Array }>;
  /** 不解码模型：配方，和指定的几棵特效树在平时的样子 */
  outline(
    model: ModelSource,
    chosen?: Chosen,
  ): Promise<{
    recipe: ModelRecipe;
    hull: Source;
    trees: { path: string; tree: Source }[];
    stillOf(trees: { path: string; tree: Source }[]): Promise<EffectState>;
  }>;
  defaultParts(model: ModelSource): Promise<number[]>;
};
