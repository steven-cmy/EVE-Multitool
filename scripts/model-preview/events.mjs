/**
 * 活动特效：早期的星门和空间站带着几种平时不显示的特效，游戏里由星系的状态打开。
 * 每种特效是一个文件，里面只有状态机和占位，要用的部件在别的文件里，这里按打开的样子接到一起。
 */
import { evaluate } from './expression.mjs';
import { link, restingState, variablesOf } from './effects.mjs';

const INVASION = '_invasion_fx_loader';
/** 打开哪种看文件名的结尾；`variables` 是游戏打开它时给控制器的值，分档的取最高一档 */
const EVENTS = [
  { id: 'corruption', ending: '_corruption_01a_loader', variables: { corruption: 1 } },
  { id: 'suppression', ending: '_suppression_01a_loader', variables: { suppression: 1 } },
  { id: 'disconnectedTriglavian', ending: INVASION, variables: { InvasionState: 1 } },
  { id: 'disconnectedEmpire', ending: INVASION, variables: { InvasionState: 2 } },
  {
    id: 'propaganda',
    ending: '_propaganda_01a',
    variables: { enablePropaganda: 1, firstShipBoarding: 0 },
  },
  { id: 'winterFireworks', ending: '_winterfirework_loader_01a', variables: {} },
  { id: 'valentineFireworks', ending: '/valentines_structure_fireworks_01', variables: {} },
];

const eventsOf = (path) => {
  const name = path.toLowerCase().replace(/\.\w+$/, '');
  return EVENTS.filter(({ ending }) => name.endsWith(ending));
};

/**
 * 船体带的特效里有哪些活动，打开的那几个要给控制器什么值。
 * @param places 见 `effectPlaces`
 * @param on 打开的开关，这个船体没有的不起作用
 * @returns `places` 是要读的特效，活动的标上 `event`，没打开的去掉了
 */
export function chooseEvents(places, on = []) {
  const events = EVENTS.filter((event) =>
    places.some(({ path }) => eventsOf(path).includes(event)),
  );
  const open = events.filter(({ id }) => on.includes(id));
  const variables = Object.assign({}, ...open.map((event) => event.variables));
  return {
    events: events.map(({ id }) => id),
    variables,
    /** 断开的星门是熄灭的 */
    disconnected: variables.InvasionState > 0,
    places: places.flatMap((place) => {
      const own = eventsOf(place.path);
      if (own.length === 0) return [place];
      return own.some((event) => open.includes(event)) ? [{ ...place, event: true }] : [];
    }),
  };
}

const isObject = (value) => value !== null && typeof value === 'object';
const toBlack = (path) => path.toLowerCase().replace(/\.red$/, '.black');

const loads = ({ _type, path }) => _type === 'Tr2ActionChildEffect' && path;

/** 每台状态机最后停在哪个状态，或者一直在哪几个状态里转圈 */
function settledStates(controller, variables) {
  const names = new Set((controller.variables ?? []).map(({ name }) => name));
  const known = variablesOf(controller, variables);
  return (controller.stateMachines ?? []).map((machine) => {
    const entered = [];
    const enter = (state) => {
      entered.push(state);
      for (const action of state.actions ?? []) {
        const name = action.path ?? action.destination?.name;
        if (action._type === 'Tr2ActionSetValue' && names.has(name)) {
          known[name] = evaluate(action.value ?? '0', known);
        }
      }
    };
    const rest = restingState(machine, known, enter);
    const loop = entered.slice(entered.indexOf(rest), -1);
    return { rest: rest && loop.length === 0 ? [rest] : [], loop };
  });
}

/**
 * 状态机转一圈就重放一次的特效文件，例如隔一会儿放一轮的烟花。每个文件做成一个一次放一份的触发部件，
 * 进到那个状态时触发一下。
 */
async function replayed(states, load) {
  const nodes = [];
  for (const { actions = [] } of states) {
    for (const [n, action] of actions.entries()) {
      const source = loads(action) && (await load(action.path));
      if (!source) continue;
      const node = {
        _type: 'EveChildEffectPropagator',
        triggerMethood: 2,
        localLocators: { locators: [{ position: [0, 0, 0] }] },
        effect: { source },
      };
      nodes.push(node);
      actions[n] = {
        _type: 'Tr2ActionSetValue',
        destination: node,
        attribute: 'trigger',
        value: '1',
      };
    }
  }
  return nodes;
}

/**
 * 把活动文件引用的别的文件都接进来。每个文件里的编号都从头编，各自先解析好引用再接。
 * @param read 按路径读一棵特效树，没有时返回 undefined
 */
export async function assembleEvent(tree, variables, read) {
  const { tree: root } = link(tree);
  const load = async (path) => {
    const found = await read(toBlack(path));
    return found && assembleEvent(found, variables, read);
  };
  const nodes = [];
  const seen = new Set();
  const visit = (node) => {
    if (!isObject(node) || seen.has(node)) return;
    seen.add(node);
    nodes.push(node);
    for (const [key, child] of Object.entries(node)) {
      // 这个文件里没有的编号；留着会对到别的文件的编号上
      if (isObject(child) && child._ref !== undefined) delete node[key];
      else visit(child);
    }
  };
  // 广告在游戏里隔一会儿换一张；这里第几个广告位就用第几张
  let slots = 0;
  const pick = (node) => {
    if (!isObject(node) || seen.has(node)) return;
    seen.add(node);
    if (node._type === 'EveChildProceduralContainer') {
      const choices = (node.selectionMethod?.parameters ?? []).filter(({ child }) => child);
      const chosen = choices[slots++ % Math.max(1, choices.length)]?.child;
      delete node.selectionMethod;
      node.objects = chosen ? [{ ...chosen, loadChildAutomatically: true }] : [];
    }
    for (const child of Object.values(node)) pick(child);
  };
  pick(root);
  seen.clear();
  visit(root);
  for (const node of nodes) {
    if (node._type === 'EveChildRef' && node.resPath && node.loadChildAutomatically !== false) {
      const child = await load(node.resPath);
      node.objects = child ? [child] : [];
    }
    if (!Array.isArray(node.controllers)) continue;
    node.controllers = (
      await Promise.all(
        node.controllers.map(async (controller) => {
          if (controller?._type !== 'Tr2ControllerReference') return controller;
          const found = controller.path && (await read(toBlack(controller.path)));
          return found && link(found).tree;
        }),
      )
    ).filter(Boolean);
    const machines = node.controllers.flatMap((controller) => settledStates(controller, variables));
    const paths = machines
      .flatMap(({ rest }) => rest)
      .flatMap(({ actions = [] }) => actions.filter(loads).map(({ path }) => path));
    const children = (await Promise.all(paths.map(load))).filter(Boolean);
    children.push(...(await replayed([...new Set(machines.flatMap(({ loop }) => loop))], load)));
    if (children.length > 0) node.objects = [...(node.objects ?? []), ...children];
  }
  return root;
}
