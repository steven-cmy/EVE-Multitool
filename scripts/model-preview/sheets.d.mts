import type { EffectMesh } from '../../src/modules/items/ui/preview/modelApi';

type Sheet<K extends EffectMesh['kind']> = Omit<
  Extract<EffectMesh, { kind: K }>,
  'matrix' | 'geometry' | 'mesh' | 'area' | 'count' | 'blend' | 'shown'
>;

/**
 * 按着色器的名字读面片的参数。
 * @param values 参数名 → 取值；@param maps 贴图名 → 路径
 */
export function sheetReader(
  values: object,
  maps: object,
): {
  fxv5(): Sheet<'layers'>;
  sunwhisps(): Sheet<'layers'>;
  texturecolor(): Sheet<'flat'>;
  flare(): Sheet<'flat'>;
  twocolorflare(): Sheet<'flat'>;
  fx3dv5(): Sheet<'shell'>;
  volumesphere(): Sheet<'haze'>;
};
