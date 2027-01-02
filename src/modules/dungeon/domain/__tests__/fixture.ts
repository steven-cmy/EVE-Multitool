import { buildList, type DungeonsFile, type RoomsFile } from '../data';

/** 两个同名站点、一个只有一间的站点、两个同名任务 */
export const listFile = (): DungeonsFile => ({
  client: 3857798,
  names: [
    { en: 'Den', zh: '巢穴' },
    { en: 'Rally Point', zh: '集结点' },
    { en: 'Spy Stash', zh: '间谍的隐藏处' },
  ],
  sites: [
    [101, 0, 24, 500011, 3, 0, 5],
    [102, 0, 31, 500010, 5, 6],
    [103, 1, 43, 500021, 9, 0],
  ],
  marks: [[102, 0, { en: 'Bunker', zh: '碉堡' }]],
  missions: [
    [7, 2, 201, 30, 5, 29, 100000, 29, 90000, 45],
    [8, 2, 202, 0, 0, 0, 0, 0, 0, 0],
  ],
  archetypes: [
    [24, { en: 'Combat Sites', zh: '战斗地点' }],
    [31, { en: 'Escalation', zh: '远征' }],
  ],
  missionDungeons: [
    [201, 500010, 3],
    [202, 500011, 4],
  ],
  counts: [
    [101, 3, 2, 1, 1, 2],
    [102, 1, 0, 4, 0, 1],
    [201, 2, 1, 0, 2, 1],
  ],
});
export const list = () => buildList(listFile());

const GATE = 0;
const SENTRY = 1;
const BOX = 2;
const ROCK = 3;
const BEACON = 4;
const MARKER = 5;
const VELDSPAR = 6;
const ICE = 7;
const PROP = 8;
/** 204：一件布景和一块石头，布景的位置上有刷怪点。203：两间有能采集的，第二间有一块不知道储量。101：三间；201：两间，第二间有两个箱子；202：信标、看不见的东西和刷怪点在同一处 */
export const roomsFile = (): RoomsFile => ({
  client: 3857798,
  types: [
    [17831, 0, 12000, { en: 'Gate', zh: '加速门' }],
    [20, 1, 0, { en: 'Sentry', zh: '炮台甲' }],
    [30, 2, 0, { en: 'Cargo', zh: '货柜' }],
    [40, 5, 0, { en: 'Rock', zh: '石头' }],
    [10124, 7, 0, { en: 'Beacon', zh: '信标灯塔' }],
    [60, 8, 0, { en: 'Marker', zh: '标记' }],
    [1230, 4, 0, { en: 'Veldspar', zh: '凡晶石' }, 0, 0.1],
    [16264, 4, 0, { en: 'Blue Ice', zh: '蓝冰矿' }, 0, 1000],
    [90, 5, 500, { en: 'Billboard', zh: '广告牌' }, 77, 0, 1],
  ],
  dungeons: {
    101: [
      {
        name: 'R0',
        spot: [0, 0, 0],
        landing: [0, 0, 0],
        gates: [[GATE, 4000, 0, 0, 1, 1]],
        items: [],
      },
      {
        name: 'R1',
        message: [
          { en: 'Incoming Transmission', zh: '接收通讯' },
          { en: 'The <a href=showinfo:30//500010>Guristas</a> wait.\n<P>\nTurn back.', zh: '回头' },
        ],
        spot: [1, 0, 0],
        landing: [0, 0, 0],
        guess: 1,
        gates: [[GATE, 0, 0, 4000, 2, 0, 445]],
        spawns: [
          [3000, 0, 0, 1],
          [1000, 100, 0, 2],
        ],
        items: [
          [SENTRY, 2000, 0, 0],
          [ROCK, 500, 0, 0, 900, 0, 0],
        ],
      },
      { name: 'R2', spot: [1, 1, 0], items: [[BOX, 100, 0, 0]] },
    ],
    102: [{ spot: [0, 0, 0], landing: [0, 0, 0], items: [[SENTRY, 100, 0, 0]] }],
    202: [
      {
        spot: [0, 0, 0],
        landing: [0, 0, 0],
        spawns: [[1000, 0, 0, 2, 900, 901]],
        spawnInfo: [[250000, 1500, 1, 1, 0]],
        items: [
          [BEACON, 1000, 0, 0],
          [MARKER, 1000, 0, 0],
        ],
      },
    ],
    204: [
      {
        spot: [0, 0, 0],
        landing: [0, 0, 0],
        spawns: [[1000, 0, 0, 1]],
        items: [
          [PROP, 1000, 0, 0],
          [ROCK, 500, 0, 0],
        ],
      },
    ],
    203: [
      { spot: [0, 0, 0], landing: [0, 0, 0], items: [[VELDSPAR, 100, 0, 0]], amounts: [[500]] },
      { spot: [0, 0, 1], items: [[SENTRY, 9, 0, 0]] },
      {
        spot: [0, 0, 2],
        items: [
          [SENTRY, 100, 0, 0],
          [VELDSPAR, 100, 0, 0, 200, 0, 0],
          [ICE, 300, 0, 0],
        ],
        amounts: [0, [1000, 0], [2]],
      },
    ],
    201: [
      { spot: [0, 0, 0], landing: [0, 0, 0], gates: [[GATE, 0, 0, 3000, -1, 0]], items: [] },
      { spot: [0, 0, 1], landing: [0, 0, 0], items: [[BOX, 100, 0, 0, 0, 0, 200]] },
    ],
  },
});
