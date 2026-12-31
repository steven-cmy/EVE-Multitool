import { zkillClient } from '@/core/capabilities/kills';
import { fetchEntityNames } from '@/core/esi/names';
import { getSdeRecord, getType, pickLocale } from '@/core/sde';
import { loadNpcNames, npcCorporationsNamed, npcEntityName } from '@/core/sde/npcNames';
import {
  IntelError,
  loadAlliance,
  loadCharacter,
  loadCorporation,
  resolveEntity,
  type EntityRef,
} from '@/modules/intel';
import type { EveLink } from '@/shared/eve-text/links';
import { entityAddress, killAddress, readKill, stationAddress } from './addresses';

/** 生成链接前要联网查的几种。`lang` 是官方名称的语言 */

const typeName = async (id: number, lang: string) =>
  pickLocale((await getType(id))?.name, lang) || String(id);

/**
 * 游戏里写出来的链接和 SDE 类型不同的空间站：Jita 4-4 在 SDE 里已换成 52678，
 * 游戏内个人信息里的写法是 1529
 */
const STATION_LINK_TYPES: Record<number, number> = { 60003760: 1529 };

export async function stationLink(id: number, name: string): Promise<EveLink | undefined> {
  const typeID = STATION_LINK_TYPES[id] ?? (await getSdeRecord('npcStations', id))?.typeID;
  return typeID ? { href: stationAddress(typeID, id), text: name } : undefined;
}

export interface FoundEntity extends EveLink {
  id: number;
  kind: 'character' | 'corporation' | 'alliance';
}

const LOADERS = {
  character: loadCharacter,
  corporation: loadCorporation,
  alliance: loadAlliance,
};

/**
 * 名称完全相同（不分大小写）或 ID 相同的角色、军团、联盟；没有时为空。
 * ESI 只按浏览器语言认 NPC 军团的名称，所以另外查本地索引
 */
export async function findEntities(input: string, lang: string): Promise<FoundEntity[]> {
  await loadNpcNames();
  const npc = npcCorporationsNamed(input);
  const refs: EntityRef[] = await resolveEntity(input).catch((error: unknown) => {
    if (error instanceof IntelError && error.kind === 'notFound') return [];
    throw error;
  });
  for (const id of npc) {
    if (!refs.some((ref) => ref.id === id)) refs.push({ kind: 'corporation', id });
  }
  return Promise.all(
    refs.map(async ({ kind, id }) => {
      const text = npcEntityName(id, lang) ?? (await LOADERS[kind](id)).name;
      return { kind, id, href: entityAddress(kind, id), text };
    }),
  );
}

/** 没有这封击毁报告时为空。名字照游戏里的样子写成“受害者 (舰船)” */
export async function killLink(input: string, lang: string): Promise<EveLink | undefined> {
  const kill = readKill(input);
  if (!kill) return undefined;
  const found = await zkillClient
    .getKillmails({ entity: { type: 'killID', id: kill.id } })
    .catch((error: unknown) => {
      // 贴的内容自带 hash 时，查不到也能生成
      if (kill.hash) return [];
      throw error;
    });
  const mail = found.find(({ killmailID }) => killmailID === kill.id);
  const hash = kill.hash ?? mail?.hash;
  if (!hash) return undefined;
  const href = killAddress(kill.id, hash);
  if (!mail) return { href, text: String(kill.id) };
  const { characterID, corporationID, shipTypeID } = mail.victim;
  const victim = characterID ?? corporationID;
  const [ship, names] = await Promise.all([
    typeName(shipTypeID, lang).catch(() => String(shipTypeID)),
    victim ? fetchEntityNames([victim]).catch(() => []) : [],
  ]);
  const name = npcEntityName(victim, lang) ?? names[0]?.name;
  return { href, text: name ? `${name} (${ship})` : ship };
}

export const shipName = typeName;
