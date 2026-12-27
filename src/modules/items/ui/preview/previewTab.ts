/** 一个物品有没有 3D 预览，在哪个标签里 */
import { modelsReady } from '@/core/backend/models';
import type { SdeType } from '@/core/sde';
import { getType } from '@/core/sde/queries';
import { hasSample } from './body/samples';
import { hasModel } from './modelApi';

/** 恒星、虫洞效应的恒星 */
const STAR_GROUPS = [6, 995];

/** 恒星、行星、卫星的预览 */
export const hasBody = async ({ typeID, groupID, graphicID }: SdeType): Promise<boolean> =>
  (STAR_GROUPS.includes(groupID) ? Boolean(graphicID) : hasSample(typeID)) && modelsReady();

/** 预览所在的标签，键见 manifest.ts；没有预览时是 undefined */
export const previewTabOf = async (
  typeID: number,
): Promise<'preview' | 'bodyPreview' | undefined> => {
  if (await hasModel(typeID)) return 'preview';
  const type = await getType(typeID);
  return type && (await hasBody(type)) ? 'bodyPreview' : undefined;
};
