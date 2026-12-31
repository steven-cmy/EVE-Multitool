import { loadCharacter, loadCorporation, resolveEntity } from '@/modules/intel';
import type { ParsedText } from '@/shared/eve-text/format';
import type { UseId } from '@/shared/eve-text/uses';
import { readMarkup } from '@/shared/eve-text/view';

export interface Found {
  kind: 'character' | 'corporation';
  id: number;
  name: string;
  use: UseId;
  parsed: ParsedText;
}

const isDescribed = (kind: string): kind is Found['kind'] =>
  kind === 'character' || kind === 'corporation';

/** 按名字或 ID 读公开的介绍；同名的角色和军团都返回。联盟没有介绍 */
export async function findDescriptions(input: string): Promise<Found[]> {
  const found: Found[] = [];
  for (const { kind, id } of await resolveEntity(input)) {
    if (!isDescribed(kind)) continue;
    const info = await (kind === 'character' ? loadCharacter(id) : loadCorporation(id));
    found.push({
      kind,
      id,
      name: info.name,
      use: kind === 'character' ? 'bio' : 'corporation',
      parsed: readMarkup(info.description ?? ''),
    });
  }
  return found;
}
