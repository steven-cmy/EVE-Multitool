import { describe, expect, it } from 'vitest';
import {
  arcMissionIDs,
  buildAgents,
  buildEpicArcs,
  researchFields,
} from '../../../../../scripts/agents.mjs';

const JITA = 30000142;
const NEXT = 30000144;
const FAR = 30004200;
const STATION = 60000001;

const agent = (characterID: number, over: object = {}, type = 2) => ({
  characterID,
  corporationID: 1000001,
  locationID: STATION,
  name: { en: `Agent ${characterID}`, zh: `代理人${characterID}` },
  agent: { agentTypeID: type, divisionID: 18, level: 2 },
  ...over,
});

const build = () =>
  buildAgents({
    // 故意不按编号排
    characters: [
      agent(5, { skills: [{ typeID: 900 }, { typeID: 902 }, { typeID: 901 }] }, 4),
      agent(1),
      agent(2, { locationID: 60000002 }),
      agent(3, { name: { en: 'exploration test' } }),
      agent(4, {
        name: { en: 'Rat', de: 'Ratte' },
        agent: { agentTypeID: 8, divisionID: 18, level: 1, isLocator: true },
      }),
      { ...agent(6), agent: undefined },
    ],
    agentsInSpace: [{ agentID: 4, dungeonID: 77, solarSystemID: NEXT }],
    stations: [
      { stationID: STATION, solarSystemID: JITA },
      { stationID: 60000002, solarSystemID: FAR },
    ],
    corporationFaction: new Map([[1000001, 500001]]),
    divisions: [{ divisionID: 18, name: { en: 'R&D' } }],
    edges: [[JITA, NEXT]],
    fields: researchFields(
      [
        [900, 'Laser', '', 1, 0, { en: 'Laser' }],
        [901, 'Astro', '', 1, 0, { en: 'Astro' }],
        [800, 'Datacore - Laser', '', 333, 0, { en: 'Datacore - Laser' }],
        [700, 'Gun', '', 5, 0, { en: 'Gun' }],
      ],
      // 等级 800 不能当成物品
      { 900: [700, 800, 800, 1], 901: [700, 800] },
    ),
  });

describe('代理人索引', () => {
  it('走不到的星系和小写开头的名字被去掉，名字文件和 agents 顺序一致', () => {
    const { agents, byLang } = build();
    expect(agents.map((row) => row[0])).toEqual([1, 4, 5]);
    expect(byLang.en).toEqual(['Agent 1', 'Rat', 'Agent 5']);
    expect(byLang.zh).toEqual(['代理人1', 'Rat', '代理人5']);
    expect(Object.keys(byLang)).toEqual(['en', 'zh', 'ja', 'ko']);
  });
  it('太空代理人的位置是负的信标编号，不在 locationID 的空间站', () => {
    const { agents, sites } = build();
    expect(agents[1]).toEqual([4, 1000001, -77, 1, 18, 8, 1]);
    expect(agents.filter((row) => row[2] === STATION).map((row) => row[0])).toEqual([1, 5]);
    expect(sites).toEqual([[77, NEXT]]);
  });
  it('科研领域只留已发布的，数据核心对得上；其他语言的不同名字另外列', () => {
    const { research, fields, names } = build();
    expect(research).toEqual([[5, 900, 901]]);
    expect(fields).toEqual([
      [900, 800, { en: 'Laser' }],
      [901, 0, { en: 'Astro' }],
    ]);
    expect(names).toEqual([[4, { de: 'Ratte' }]]);
  });
});

it('史诗任务：三种步骤，课程没有重做间隔', () => {
  const arcs = [
    {
      epicArcID: 2,
      name: { en: 'Course' },
      arcRestartInterval: 1,
      missions: [{ missionID: 13, agentID: 1 }],
    },
    {
      epicArcID: 1,
      name: { en: 'Arc' },
      factionID: 500001,
      arcRestartInterval: 129600,
      missions: [
        { missionID: 10, agentID: 1, nextMissions: [11, 12] },
        { missionID: 11, agentID: 2 },
        { missionID: 12, agentID: 2 },
      ],
    },
  ];
  expect([...arcMissionIDs(arcs)].sort()).toEqual([10, 11, 12, 13]);
  const [arc, course] = buildEpicArcs(
    arcs,
    new Map([
      [10, { name: { en: 'Fight' }, killMission: { dungeonID: 9 } }],
      [11, { name: { en: 'Haul' }, courierMission: {} }],
      [12, { name: { en: 'Chat' } }],
    ]),
  );
  expect(arc).toMatchObject({ id: 1, factionID: 500001, restartDays: 90 });
  expect(arc!.steps.map((step) => [step.kind, step.dungeonID, step.next])).toEqual([
    ['site', 9, [11, 12]],
    ['courier', undefined, []],
    ['talk', undefined, []],
  ]);
  expect(course!.restartDays).toBeUndefined();
});
