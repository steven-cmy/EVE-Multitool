import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { rangeUnits, unitOfEngagement } from '../analysis';
import { mergeBattles } from '../battle';
import { discoverAll, discoverRange, type KillSource } from '../discover';
import { clusterEngagements } from '../engagement';
import { normalizeKills } from '../normalize';
import { expandBattles } from '../track';
import type { BattleKillmail } from '../types';
import { corpusEnv, corpusTopology } from './corpus';

/**
 * 12-18 23:14–23:20 的真实战斗：J112630 里同一处连着打掉 3 艘，1 分 51 秒后同一批人到隔壁 J145335 又打掉 1 艘。
 * 挨打的是同一拨（联盟 99013747）的人，但第 4 封的受害者是新人，没有「回来的人」。
 * 夹具是后端 /v1/kills/window 对两个星系 22:30–00:00 的原样响应。
 */
const read = (file: string): BattleKillmail[] =>
  JSON.parse(readFileSync(join(__dirname, 'fixtures', 'missed', file), 'utf8')).kills;
const ALL = [...read('j112630.json'), ...read('j145335.json')];
const FOUR = [140617295, 140617362, 140617379, 140617402];
const THREE = FOUR.slice(0, 3);
const ids = (kills: { killmailID: number }[]) =>
  kills.map((kill) => kill.killmailID).sort((a, b) => a - b);

const involves = (kill: BattleKillmail, type: string, id: number) =>
  [kill.victim, ...kill.attackers].some(
    (who) => (who as Record<string, number | undefined>)[type] === id,
  );

const source: KillSource = {
  async getKillmails(query) {
    return query.entity.type === 'killID'
      ? ALL.filter((kill) => kill.killmailID === query.entity.id)
      : [];
  },
  async getWindow(entity, from, to) {
    return ALL.filter((kill) => {
      const at = Date.parse(kill.time);
      if (at < from || at > to) return false;
      return entity.type === 'systemID'
        ? kill.solarSystemID === entity.id
        : involves(kill, entity.type, entity.id);
    });
  },
};

const NOW = Date.UTC(2026, 11, 19, 6, 0, 0);
const topology = async () => corpusTopology();

describe('追到隔壁虫洞的同一场战斗', () => {
  it.each(FOUR)('单封入口 %i 得到同一场 4 封', async (killmailID) => {
    const kill = ALL.find((k) => k.killmailID === killmailID)!;
    const found = await discoverAll(
      source,
      [{ systemID: kill.solarSystemID, atMs: Date.parse(kill.time), focusKillID: killmailID }],
      { now: () => NOW },
    );
    const seed = found.engagements.find((e) => e.id === found.selectedID)!;
    const expanded = await expandBattles(
      source,
      {
        seed: unitOfEngagement(seed),
        kills: seed.kills,
        marginMs: 30 * 60_000,
        focusKillID: killmailID,
        focusKillIDs: [killmailID],
        systemKills: found.kills.filter((k) => k.solarSystemID === seed.solarSystemID),
        now: NOW,
      },
      topology,
    );
    const selected = expanded.battles.find((battle) => battle.id === expanded.selectedID)!;
    expect(ids(selected.kills)).toEqual(FOUR);
  });

  it('两个星系 + 时间段入口：一场 4 封', async () => {
    const found = await discoverRange(
      source,
      [31001540, 31001874],
      Date.UTC(2026, 11, 18, 22, 30),
      Date.UTC(2026, 11, 19, 0, 0),
    );
    const units = rangeUnits(found.engagements, found.kills);
    expect(units.map((unit) => ids(unit.kills))).toEqual([FOUR]);
  });

  it('只选 J112630 的时间段入口：只有这个星系的 3 封', async () => {
    const found = await discoverRange(
      source,
      [31001540],
      Date.UTC(2026, 11, 18, 22, 30),
      Date.UTC(2026, 11, 19, 0, 0),
    );
    expect(rangeUnits(found.engagements, found.kills).map((unit) => ids(unit.kills))).toEqual([
      THREE,
    ]);
  });

  it('直接合并：4 封一场，第 4 封不再落单', () => {
    const kills = normalizeKills(ALL);
    const { engagements, isolated } = clusterEngagements(kills, { minKills: 1 });
    const merged = mergeBattles(engagements, corpusTopology(), { env: corpusEnv }, isolated);
    expect(merged.map((battle) => ids(battle.kills))).toEqual([FOUR]);
  });
});
