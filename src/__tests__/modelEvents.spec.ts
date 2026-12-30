// @vitest-environment node
/** 星门和空间站的活动特效：认出有哪些，打开的接成一棵树 */
import { describe, expect, it } from 'vitest';
import { assembleEvent, chooseEvents } from '../../scripts/model-preview/events.mjs';
import { effectStates, liveOf } from './liveStates';

const place = (name: string) => ({ path: `res:/gate/${name}.black` });
const PLACES = [
  'csg_fx',
  'csg_propaganda_01a',
  'csg_invasion_fx_loader',
  'csg_suppression_01a_loader',
  'CSG_corruption_01a_loader',
].map(place);

describe('有哪些活动', () => {
  it('按文件名的结尾认，都关着时一个活动文件都不读', () => {
    const found = chooseEvents(PLACES);
    expect(found.events).toEqual([
      'corruption',
      'suppression',
      'disconnectedTriglavian',
      'disconnectedEmpire',
      'propaganda',
    ]);
    expect(found.places).toEqual([place('csg_fx')]);
    expect(found).toMatchObject({ variables: {}, disconnected: false });
  });

  it('只读打开的，两种断开是同一个文件、不同的值；没有的活动不起作用', () => {
    const found = chooseEvents(PLACES, ['disconnectedEmpire', 'propaganda']);
    expect(found.places.map(({ path, event }) => [path, event])).toEqual([
      ['res:/gate/csg_fx.black', undefined],
      ['res:/gate/csg_propaganda_01a.black', true],
      ['res:/gate/csg_invasion_fx_loader.black', true],
    ]);
    expect(found.variables).toEqual({
      InvasionState: 2,
      enablePropaganda: 1,
      firstShipBoarding: 0,
    });
    expect(found.disconnected).toBe(true);
    expect(chooseEvents([place('csg_fx')], ['corruption'])).toEqual({
      events: [],
      variables: {},
      disconnected: false,
      places: [place('csg_fx')],
    });
  });
});

describe('建筑的节日烟花', () => {
  it('不看建筑里关着的分组，都列出来', () => {
    const found = chooseEvents(
      ['cm1_winterfirework_loader_01a', 'valentines_structure_fireworks_01'].map(place),
    );
    expect(found.events).toEqual(['winterFireworks', 'valentineFireworks']);
  });

  it('状态机转一圈放一轮的，换成触发一次的部件', async () => {
    const loader = {
      controllers: [
        {
          _type: 'Tr2Controller',
          variables: [],
          stateMachines: [
            {
              states: [
                { name: 'Wait', transitions: [{ name: 'Fire', condition: 'StateTime() > 1' }] },
                {
                  name: 'Fire',
                  actions: [{ _type: 'Tr2ActionChildEffect', path: 'res:/burst.red' }],
                  transitions: [{ name: 'Wait', condition: 'StateTime() > 1' }],
                },
              ],
            },
          ],
        },
      ],
    };
    const { open, read } = files({ 'res:/burst.black': { lights: [light([1, 0, 0, 1])] } });
    const tree = await assembleEvent(loader, {}, open);
    expect(read).toEqual(['res:/burst.black']);
    const live = liveOf([{ tree, event: true }]);
    live.step(0);
    expect(live.read().lights).toHaveLength(1);
  });
});

const light = (color: number[], more = {}) => ({
  _type: 'Tr2PointLight',
  position: [0, 0, 0],
  color,
  brightness: 1,
  radius: 10,
  ...more,
});
const statesOf = (tree: object, variables = {}, event = true, hull = {}) =>
  effectStates([{ tree, event }], hull, { colorSet: {} }, new Set(['primary']), variables);
const redsOf = ({ lights }: { lights: { color: number[] }[] }) =>
  lights.map(({ color }) => color[0]);
/** 测试用的客户端：路径 → 特效树 */
const files = (all: Record<string, object>) => {
  const read: string[] = [];
  return {
    read,
    open: async (path: string) => {
      read.push(path);
      return all[path] as Record<string, unknown> | undefined;
    },
  };
};

describe('接进别的文件', () => {
  const loader = {
    controllers: [
      {
        _type: 'Tr2Controller',
        variables: [{ name: 'corruption' }],
        stateMachines: [
          {
            states: [
              { name: 'Start', transitions: [{ name: 'On', condition: 'corruption > 0' }] },
              {
                name: 'On',
                actions: [{ _type: 'Tr2ActionChildEffect', path: 'res:/Fx/Corruption.red' }],
              },
            ],
          },
        ],
      },
    ],
  };

  it('控制器停在的状态要加载哪个文件就接哪个，值没给到的不接', async () => {
    const client = files({ 'res:/fx/corruption.black': { lights: [light([1, 0, 0])] } });
    const off = await assembleEvent(loader, {}, client.open);
    expect(client.read).toEqual([]);
    expect(statesOf(off).still.lights).toEqual([]);
    const on = await assembleEvent(loader, { corruption: 1 }, client.open);
    expect(redsOf(statesOf(on, { corruption: 1 }).still)).toEqual([1]);
  });

  it('文件编号相同也不串，共用的控制器各用各的', async () => {
    /** 曲线把自己那盏灯调到 `level`；两个文件的编号一样 */
    const lamp = (level: number) => ({
      lights: [light([1, 1, 1], { _id: 1 })],
      curveSets: [
        {
          _type: 'TriCurveSet',
          name: 'level_cs',
          playOnLoad: false,
          ranges: [{ name: 'on', startTime: 0, endTime: 1 }],
          curves: [
            {
              _type: 'Tr2CurveScalar',
              _id: 2,
              keys: [{ value: level }, { time: 1, value: level }],
            },
          ],
          bindings: [
            {
              sourceObject: { _ref: 2 },
              destinationObject: { _ref: 1 },
              destinationAttribute: 'brightness',
            },
          ],
        },
      ],
      controllers: [{ _type: 'Tr2ControllerReference', path: 'res:/Shared.red' }],
    });
    const client = files({
      'res:/one.black': lamp(2),
      'res:/two.black': lamp(5),
      'res:/shared.black': {
        _type: 'Tr2Controller',
        stateMachines: [
          {
            startState: { _ref: 1 },
            states: [
              {
                name: 'On',
                _id: 1,
                actions: [
                  { _type: 'Tr2ActionPlayCurveSet', curveSetName: 'level_cs', rangeName: 'on' },
                ],
              },
            ],
          },
        ],
      },
    });
    const refs = ['res:/One.red', 'res:/Two.red'].map((resPath) => ({
      _type: 'EveChildRef',
      resPath,
    }));
    const tree = { objects: [...refs, { lights: [light([9, 9, 9], { _id: 1 })] }] };
    const whole = await assembleEvent(tree, {}, client.open);
    expect(redsOf(statesOf(whole).still)).toEqual([2, 5, 9]);
  });

  it('不自动加载的不读，客户端里没有的跳过', async () => {
    const client = files({ 'res:/a.black': { lights: [light([1, 1, 1])] } });
    const tree = {
      objects: [
        { _type: 'EveChildRef', resPath: 'res:/a.red', loadChildAutomatically: false },
        { _type: 'EveChildRef', resPath: 'res:/missing.red' },
      ],
    };
    expect(statesOf(await assembleEvent(tree, {}, client.open)).still.lights).toEqual([]);
    expect(client.read).toEqual(['res:/missing.black']);
  });

  it('第几个广告位用第几张广告，超过张数从头数，只读选中的', async () => {
    const ads = [1, 2, 3];
    const client = files(
      Object.fromEntries(ads.map((n) => [`res:/ad${n}.black`, { lights: [light([n, 0, 0])] }])),
    );
    const slot = (list: number[]) => ({
      _type: 'EveChildProceduralContainer',
      selectionMethod: {
        parameters: list.map((n) => ({
          child: {
            _type: 'EveChildRef',
            resPath: `res:/Ad${n}.red`,
            loadChildAutomatically: false,
          },
        })),
      },
    });
    const tree = { objects: [slot([1, 2]), slot([1, 2]), slot([3, 1])] };
    const whole = await assembleEvent(tree, {}, client.open);
    expect(redsOf(statesOf(whole).still)).toEqual([1, 2, 3]);
    client.read.length = 0;
    await assembleEvent({ objects: [slot([1, 2])] }, {}, client.open);
    expect(client.read).toEqual(['res:/ad1.black']);
  });
});

describe('活动里的实物和贴图', () => {
  const mesh = (area: string, file: string, more = {}) => ({
    _type: 'EveChildMesh',
    mesh: {
      geometryResPath: 'res:/a.gr2',
      [area]: [{ effect: { effectFilePath: `res:/fx/${file}.fx`, ...more } }],
    },
  });

  it('船体着色器的只在活动里画，按不透明的材质', () => {
    const tree = { objects: [mesh('opaqueAreas', 'quadv5')] };
    expect(statesOf(tree).still.meshes).toMatchObject([
      { kind: 'surface', blend: 'solid', opaque: true },
    ]);
    expect(statesOf(tree, {}, false).still.meshes).toEqual([]);
  });

  it('写了三张的才用第三张颜色图，排在遮罩后面', () => {
    const effect = (count: string) => ({
      options: [{ name: 'DIFFUSE_MAP_COUNT', value: count }],
      parameters: [
        { name: 'TextureTransform3', value: [1, 2, 3, 4] },
        { name: 'TextureScroll3', value: [5, 6, 7, 8] },
      ],
      resources: ['DiffuseMap1', 'DiffuseMap2', 'DiffuseMap3', 'MaskMap'].map((name) => ({
        name,
        resourcePath: `res:/${name}.dds`,
      })),
    });
    const tree = {
      objects: ['TWO', 'THREE'].map((n) => mesh('additiveAreas', 'ubershader', effect(n))),
    };
    const [two, three] = statesOf(tree, {}, false).still.meshes;
    expect(two).toMatchObject({
      maps: ['res:/DiffuseMap1.dds', 'res:/DiffuseMap2.dds', 'res:/MaskMap.dds', null],
      transforms: { 3: [0, 0, 1, 1] },
      scrolls: { 3: [0, 0, 0, 0] },
    });
    expect(three).toMatchObject({
      maps: { 2: 'res:/MaskMap.dds', 3: 'res:/DiffuseMap3.dds' },
      transforms: { 3: [1, 2, 3, 4] },
      scrolls: { 3: [5, 6, 7, 8] },
    });
  });
});

describe('和星门的启动状态', () => {
  /** 启动时亮 5，没启动时亮 1 */
  const gate = {
    lights: [light([1, 1, 1], { _id: 1 })],
    curveSets: [
      {
        _type: 'TriCurveSet',
        name: 'Structure_Gate',
        ranges: [
          { name: 'Inactive', startTime: 0, endTime: 0 },
          { name: 'Active_Linked', startTime: 10, endTime: 12 },
        ],
        curves: [{ _type: 'Tr2CurveScalar', _id: 2, keys: [{ value: 1 }, { time: 10, value: 5 }] }],
        bindings: [
          {
            sourceObject: { _ref: 2 },
            destinationObject: { _ref: 1 },
            destinationAttribute: 'brightness',
          },
        ],
      },
    ],
  };
  const event = { lights: [light([7, 7, 7])] };
  const run = (variables: Record<string, number>) =>
    effectStates(
      [{ tree: gate }, { tree: event, event: true }],
      {},
      { colorSet: {} },
      new Set(['primary']),
      variables,
    );

  it('断开的星门一直熄灭，不能再启动', () => {
    const states = run({ InvasionState: 1 });
    expect(redsOf(states.still)).toEqual([1, 7]);
    expect(redsOf(states.moving)).toEqual([1, 7]);
    expect(states.still.beams).toEqual([]);
    expect(states).not.toHaveProperty('gateOff');
  });

  it('别的活动开着时，星门关掉了也照样画', () => {
    const states = run({ corruption: 1 });
    expect(redsOf(states.still)).toEqual([5, 7]);
    expect(redsOf(states.gateOff!)).toEqual([1, 7]);
  });

  it('船体自己的特效也收到活动的值', () => {
    const tree = {
      lights: [light([1, 1, 1], { _id: 1 })],
      controllers: [
        {
          _type: 'Tr2Controller',
          variables: [{ name: 'InvasionState' }],
          stateMachines: [
            {
              states: [
                { name: 'A', transitions: [{ name: 'B', condition: 'InvasionState == 2' }] },
                {
                  name: 'B',
                  actions: [
                    {
                      _type: 'Tr2ActionSetValue',
                      destination: { _ref: 1 },
                      attribute: 'brightness',
                      value: '3',
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    };
    expect(redsOf(statesOf(tree, { InvasionState: 1 }, false).still)).toEqual([1]);
    expect(redsOf(statesOf(tree, { InvasionState: 2 }, false).still)).toEqual([3]);
  });
});
