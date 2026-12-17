import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { mergeBattles } from '../battle';
import { clusterEngagements, dropNpcAttackers } from '../engagement';
import type { KillSource } from '../discover';
import { inferLoneParties, judgeFromRecent } from '../lone';
import { findOperationList } from '../operationList';
import { clusterSides } from '../sides';
import type { BattleKill } from '../types';
import { corpusEnv, corpusTopology } from './corpus';

/** 虫洞蹲点样本（2026-12-10，含 140460811），后端按实体取的原样响应 */
const data = JSON.parse(
  gunzipSync(readFileSync(join(__dirname, 'fixtures', 'camp', 'camp.json.gz'))).toString('utf8'),
) as { day: BattleKill[]; recent98825034: BattleKill[]; recent98453777: BattleKill[] };

const prepare = (kills: BattleKill[]) =>
  kills.map((kill) => dropNpcAttackers({ ...kill, iskValue: 0 }));

const run = () => {
  const { engagements, isolated } = clusterEngagements(prepare(data.day), {
    env: corpusEnv,
    isResidentialWormhole: corpusEnv.isResidentialWormhole,
  });
  const battles = mergeBattles(engagements, corpusTopology(), { env: corpusEnv }, isolated);
  const battle = battles.find((b) => b.kills.some((k) => k.killmailID === 140460811))!;
  return { battles, battle };
};

describe('蹲点吸收：140460811 所在战斗', () => {
  it('一场 7 封，16:18:31 到 16:33:52', () => {
    const { battle } = run();
    expect(battle.kills.map((k) => k.killmailID)).toEqual([
      140460636, 140460648, 140460655, 140460720, 140460811, 140460836, 140460879,
    ]);
    expect(battle.startedAt).toContain('16:18:31');
    expect(battle.endedAt).toContain('16:33:52');
  });

  it('落单方推断：Congregation Hold 走长窗口归到 99014712，Valta Atsa Cas 不归队', async () => {
    const { battle } = run();
    const clustering = clusterSides(battle.kills, { env: corpusEnv });
    const pool = prepare([...data.day, ...data.recent98825034, ...data.recent98453777]);
    const all = [...new Map(pool.map((k) => [k.killmailID, k])).values()];
    const source: KillSource = {
      async getKillmails() {
        return [];
      },
      async getWindow(entity) {
        return all.filter((k) =>
          [k.victim, ...k.attackers].some((who) =>
            entity.type === 'corporationID'
              ? who.corporationID === entity.id
              : who.allianceID === entity.id,
          ),
        );
      },
    };
    const found = await inferLoneParties(source, {
      kills: battle.kills,
      clustering,
      atMs: (Date.parse(battle.startedAt) + Date.parse(battle.endedAt)) / 2,
    });
    expect([...found.keys()]).toEqual(['c:98825034']);
    expect(found.get('c:98825034')).toMatchObject({
      sideId: clustering.assignment.get('a:99014712'),
      window: 'long',
    });
  });

  it('推断落单方前分四方；30 天击杀把 98825034 并到 99014712，98453777 保持单独', () => {
    const { battle, battles } = run();
    const { assignment } = clusterSides(battle.kills, { env: corpusEnv });
    const side = (key: string) => assignment.get(key)!;
    expect(side('a:99013357')).toBe(side('c:98828811'));
    expect(new Set(['a:99013357', 'a:99014712', 'c:98825034', 'c:98453777'].map(side)).size).toBe(
      4,
    );

    const ignore = new Set(battle.kills.map((k) => k.killmailID));
    const judge = (party: string, recent: BattleKill[]) =>
      judgeFromRecent(party, prepare(recent), assignment, ignore);
    expect(judge('c:98825034', data.recent98825034)?.sideId).toBe(side('a:99014712'));
    expect(judge('c:98453777', data.recent98453777)).toBeUndefined();

    const merged = new Map(assignment).set('c:98825034', side('a:99014712'));
    const others = battles.filter((b) => b.id !== battle.id);
    expect(findOperationList(battle, merged, others, {}, corpusEnv)).toEqual([]);
  });
});
