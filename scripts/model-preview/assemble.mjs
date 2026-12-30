/**
 * 把一件物品的配方、模型和特效凑成预览要用的一份。不读文件也不联网，资源怎么取由调用的一方给，
 * 所以开发服务器和浏览器都能用。
 */
import { backdropOf, previewSky, reflectionOf } from './backdrop.mjs';
import { decodeBlack, decodeGeometry, decodeStill, matchVertices } from './decode.mjs';
import { grainsOf, stillEmitters } from './dust.mjs';
import {
  effectPlaces,
  effectsOf,
  hasGate,
  INTRO_FILE,
  introOf,
  lightProfile,
  link,
  locatorsOf,
} from './effects.mjs';
import { assembleEvent, chooseEvents } from './events.mjs';
import { glowsOf } from './glows.mjs';
import { createLive, pruned } from './live.mjs';
import { COMMON, loadedIn, plainArea, stand } from './missiles.mjs';
import {
  buildRecipe,
  defaultParts,
  materialNames,
  mergeHulls,
  variantPath,
  visibleGroups,
} from './recipe.mjs';
import { overlaysOf } from './overlay.mjs';
import { MOUNTED_CLIPS, startOf, TURRET_CLIPS, withWarp } from './rig.mjs';
import {
  AMMO_STAGE_FILES,
  mountsOf,
  STAGE_FILES,
  stageOf,
  turretArea,
  turretMaterialNames,
} from './turrets.mjs';

const FACTORY = 'res:/dx9/model/spaceobjectfactory';
const SCENES = 'res:/dx9/scene';
/** 没有灯光和特效 */
const PLAIN = {
  lights: [],
  flares: [],
  meshes: [],
  emitters: [],
  beams: [],
  dust: [],
  traffic: [],
  clouds: [],
};

/** 一份数据里提到的贴图和模型 */
export function filesIn(value, found = new Set()) {
  if (typeof value === 'string') {
    if (/^res:\/.*\.(dds|gr2)$/i.test(value)) found.add(value);
  } else if (value && typeof value === 'object') {
    for (const item of Object.values(value)) filesIn(item, found);
  }
  return [...found];
}

/**
 * 玩家建筑周围的航道灯、全息标志和光雾另有一份配方，每种状态一份，和建筑叠在一起画。
 * 用平时的那种（护盾可以被攻击）：灯是白、橙、青三色，和游戏里一样。
 */
const STATE = '_vul_active_state';
const STATE_SETS = [
  'spriteSets',
  'spriteLineSets',
  'planeSets',
  'spotlightSets',
  'hazeSets',
  'lightSets',
];

/** 叠上状态配方；它的骨骼编号是自己模型里的，和建筑的对不上，也不会动 */
export function withState(hull, state) {
  const still = (set) => ({
    ...set,
    skinned: false,
    items: (set.items ?? []).map((item) => ({ ...item, boneIndex: undefined })),
  });
  return {
    ...hull,
    ...Object.fromEntries(
      STATE_SETS.map((name) => [name, [...(hull[name] ?? []), ...(state[name] ?? []).map(still)]]),
    ),
  };
}

/** 配方写的贴图在客户端里的路径；有的还写着打包前的格式（.tga），客户端里是 .dds */
export async function findTexture(file, has) {
  for (const path of [file, file.replace(/\.\w+$/, '.dds')]) if (await has(path)) return path;
  return undefined;
}

/** 模型顶点离原点最远多少；位置排在数据的最前面 */
function farthest(data, vertices) {
  const at = new Float32Array(data.buffer, data.byteOffset, vertices * 3);
  let most = 0;
  for (let i = 0; i < at.length; i += 3)
    most = Math.max(most, Math.hypot(...at.subarray(i, i + 3)));
  return most;
}

/** 只留最近用过的几份 */
export function recent(limit) {
  const kept = new Map();
  return (key, make) => {
    let job = kept.get(key);
    kept.delete(key);
    job ??= make().catch((error) => {
      // 失败的不留，下次重试
      if (kept.get(key) === job) kept.delete(key);
      throw error;
    });
    kept.set(key, job);
    if (kept.size > limit) kept.delete(kept.keys().next().value);
    return job;
  };
}

/**
 * 这几样都相同，特效就一样。有的船体共用一个模型，特效却不同，所以两样都写上；
 * 有没有跃迁也要写，NPC 的同一种船没有跃迁那几段。
 */
export const effectKeyOf = (model, recipe, options) =>
  [
    model.hull,
    recipe.geometry,
    Boolean(model.warps),
    options?.look?.faction ?? model.faction,
    ...(options?.events ?? []),
  ].join('|');

/**
 * @param read 按路径读一个资源，没有时返回 undefined
 * @param has 有没有这个资源
 * @param onMissing 配方里写了、客户端里却没有的文件
 * @param shapesKept 解码后的模型留几个
 */
export function createAssembler({ read, has, onMissing, shapesKept = 6 }) {
  const shapes = recent(shapesKept);
  const effectFiles = recent(50);
  const recipes = recent(200);
  const eventTrees = recent(10);
  const need = async (name) => {
    const body = await read(name);
    if (!body) throw new Error(`not in the client resource list: ${name}`);
    return body;
  };
  const black = (name) =>
    recipes(name.toLowerCase(), async () => decodeBlack(await need(`${name}.black`)));
  const factory = (folder, name) => black(`${FACTORY}/${folder}/${name}`);

  /** 换用涂装子目录里的贴图，没有的保持原样；配方写了、客户端里却没有的去掉 */
  const existing = async (textures, folder) =>
    Object.fromEntries(
      (
        await Promise.all(
          Object.entries(textures).map(async ([name, file]) => {
            const variant = variantPath(file, folder);
            if (await has(variant)) return [name, variant];
            if (await has(file)) return [name, file];
            onMissing?.(file);
            return undefined;
          }),
        )
      ).filter(Boolean),
    );

  const textureOf = async (file) => {
    const path = await findTexture(file, has);
    if (!path) onMissing?.(file);
    return path;
  };

  /** 特效的贴图换成客户端里有的；缺了就画不对的返回 false */
  const textured = async (item) => {
    if (item.maps) {
      const maps = await Promise.all(item.maps.map((map) => map && textureOf(map)));
      if (maps.includes(undefined)) return false;
      item.maps = maps;
    } else if (item.textures) item.textures = await existing(item.textures);
    return true;
  };

  /** 模型或贴图不在客户端里、画不了的是哪几项。贴图路径顺便换成客户端里有的 */
  const missingIn = async (state) => {
    const gone = {};
    const check = async (list, ready) => {
      // 地图打包的那一份没有老式粒子
      if (!state[list]) return;
      const found = await Promise.all(state[list].map(ready));
      gone[list] = found.flatMap((ok, i) => (ok ? [] : [i]));
    };
    const present = async (file) => {
      if (file && (await has(file))) return true;
      if (file) onMissing?.(file);
      return false;
    };
    await check(
      'meshes',
      async (item) => (await textured(item)) && (!item.geometry || (await present(item.geometry))),
    );
    await check('beams', textured);
    await check(
      'dust',
      async (item) =>
        (await Promise.all(item.looks.map(textured))).every(Boolean) &&
        (!item.geometry || (await present(item.geometry))),
    );
    await check(
      'traffic',
      async (item) => (await present(item.routes)) && (await present(item.spots)),
    );
    return gone;
  };

  /** 去掉画不了的，别的照常画 */
  const drawable = async (state) => {
    const gone = await missingIn(state);
    for (const [list, numbers] of Object.entries(gone)) {
      state[list] = state[list].filter((_, i) => !numbers.includes(i));
    }
    return state;
  };

  /** 特效树里的贴图路径换成客户端里有的；引擎开着时在主线程里读同一棵树 */
  const repath = async (tree) => {
    const effects = [];
    const seen = new Set();
    const visit = (node) => {
      if (node === null || typeof node !== 'object' || seen.has(node)) return;
      seen.add(node);
      if (node._type === 'Tr2Effect') effects.push(node);
      for (const child of Object.values(node)) visit(child);
    };
    visit(tree);
    await Promise.all(
      effects
        .flatMap((effect) => effect.resources ?? [])
        .map(async (map) => {
          if (map.resourcePath)
            map.resourcePath = (await findTexture(map.resourcePath, has)) ?? map.resourcePath;
        }),
    );
    return tree;
  };

  /** 实时运行要的一份：特效树、配色、灯位，和船体自己的发光部件（见 live.mjs） */
  const liveOf = async (trees, hull, faction, groups, variables) => {
    const glows = await drawable({ ...PLAIN, ...glowsOf(hull, faction, groups) });
    const disconnected = variables.InvasionState > 0;
    const sources = await Promise.all(
      trees.map(async (place) => ({ ...place, tree: await repath(pruned(place.tree)) })),
    );
    const live = {
      sources,
      size: hull.boundingSphere?.[3] ?? 0,
      locators: locatorsOf(hull),
      faction,
      variables,
      glows,
      disconnected,
      gate: !disconnected && trees.some(({ tree }) => hasGate(tree)),
    };
    for (const source of sources) {
      const own = { ...live, sources: [source], glows: {} };
      source.skip = await missingIn(createLive(own).read());
    }
    return live;
  };

  /** 船体配方。`parts` 是三级战略巡洋舰四个子系统位各用第几种外形，不传就用默认模型的 */
  async function hullOf({ hull: name, slots }, parts) {
    const whole = await factory('hulls', name);
    if (!slots) {
      const around = `${name}${STATE}`;
      return (await has(`${FACTORY}/hulls/${around}.black`))
        ? { hull: withState(whole, await factory('hulls', around)) }
        : { hull: whole };
    }
    const chosen = parts ?? defaultParts(whole);
    const hulls = await Promise.all(
      chosen.map((variant, i) => factory('hulls', `${name}_s${i + 1}v${variant}`)),
    );
    return { ...mergeHulls(hulls), hulls };
  }

  /** 涂装换用的势力配方；客户端里没有的用船自己的 */
  const factionOf = async (model, look) => {
    if (look?.faction) {
      if (await has(`${FACTORY}/factions/${look.faction}.black`)) {
        return factory('factions', look.faction);
      }
      onMissing?.(`faction ${look.faction}`);
    }
    return factory('factions', model.faction);
  };

  /** 材质名称 → 材质配方 */
  const materialsOf = async (names) =>
    Object.fromEntries(
      await Promise.all(
        names.map(async (name) => {
          // 有的配方写了客户端里没有的材质，当作没写
          if (await has(`${FACTORY}/materials/${name}.black`))
            return [name, await factory('materials', name)];
          onMissing?.(`material ${name}`);
          return [name, undefined];
        }),
      ),
    );

  /** 种族的预览场景里的星云 */
  const skyOf = async (race) => {
    const scene = `${SCENES}/preview/${race}`;
    const own = (await has(`${scene}.black`)) && previewSky(await black(scene));
    // 有的种族没有场景，有的（塔洛迦）场景里没有星云
    const sky = own || previewSky(await black(`${SCENES}/preview/generic`));
    if (!sky) throw new Error(`no nebula in the preview scene: ${race}`);
    return sky;
  };

  /** 炮台的配色和模型路径。`wearer` 是装着它的船，配色跟着船；没有时用它自己的势力 */
  async function turretPlan({ turret, faction: own }, wearer, look) {
    const [tree, faction] = await Promise.all([
      black(turret),
      wearer ? factionOf(wearer, look) : own && factory('factions', own),
    ]);
    const materials = await materialsOf(faction ? turretMaterialNames(faction, look) : []);
    const areaFor = async (count) => {
      const area = turretArea(tree, count, { faction, look, materials });
      area.textures = await existing(area.textures);
      return area;
    };
    return { geometry: tree.geometryResPath, locator: tree.locatorName, areaFor };
  }

  /** 炮台的模型：装在船上的只有展开以后的姿势，单独看的还有展开、收起、开火和装填 */
  async function buildTurret(model, wearer, look) {
    const { geometry, locator, areaFor } = await turretPlan(model, wearer, look);
    const { data, info, rig } = await shapes([geometry, Boolean(wearer)].join('|'), async () =>
      decodeGeometry(await need(geometry), wearer ? MOUNTED_CLIPS : TURRET_CLIPS),
    );
    const areas = [await areaFor(info.areas.length)];
    return { json: { geometry: info, areas, rig, locator }, data };
  }

  /** 导弹的贴图和形状。有自己模型的，材质用它的发射器的 */
  async function missilePlan({ missile }) {
    // 自己的文件
    const geometry = `${missile}.gr2`;
    if (await has(geometry)) {
      const area = turretArea(await black(missile.replace(/_missile$/, '_t1')), 1, {});
      const own = Object.entries(area.textures).map(([name, file]) => [
        name,
        file.toLowerCase().replace(/_t1(_\w+\.dds)$/, '_missile$1'),
      ]);
      const found = await Promise.all(own.map(([, file]) => has(file)));
      area.textures = Object.fromEntries(own.filter((_, i) => found[i]));
      return { geometry, area, nose: 'z' };
    }
    // 发射器里装着的
    const loaded = loadedIn(missile);
    if (loaded) {
      const turret = missile.replace(/_missile$/, '_t1');
      const launcher = await turretPlan({ turret, faction: 'caldaribase' });
      return { geometry: launcher.geometry, area: await launcher.areaFor(1), ...loaded };
    }
    const [own, common] = (await Promise.all([black(missile), black(COMMON.recipe)])).map(
      ({ warheads }) => warheads[0],
    );
    const scale = {
      length: own.warheadLength / common.warheadLength,
      width: own.warheadRadius / common.warheadRadius,
    };
    return { geometry: COMMON.geometry, area: plainArea(COMMON.albedo), nose: 'z', scale };
  }

  async function buildMissile(model) {
    const { geometry, area, bone, nose, scale } = await missilePlan(model);
    const shape = await shapes([geometry, bone].join('|'), async () =>
      decodeGeometry(await need(geometry), {}, bone),
    );
    const { data, info } = stand(shape, nose, scale);
    // 底座以下不画是给炮台用的，弹体整枚都画
    return {
      json: { geometry: info, areas: [{ ...area, count: info.areas.length, cut: -1 }] },
      data,
    };
  }

  /** 单独看一件装备时的背景 */
  const surroundings = async ({ race, missile }) => {
    const files = missile ? AMMO_STAGE_FILES : STAGE_FILES;
    const [scene, ship, sky] = await Promise.all([
      black(files.scene),
      black(files.ship),
      skyOf(race),
    ]);
    return { stage: stageOf(scene, ship), sky };
  };

  /** 除模型以外的一切 */
  async function plan(model, { look, parts, events: on } = {}) {
    const { race: raceName, backdrop } = model;
    const { hull: whole, hulls, offsets } = await hullOf(model, parts);
    const [faction, race, generic, pattern, sky, window] = await Promise.all([
      factionOf(model, look),
      factory('races', raceName),
      black(`${FACTORY}/generic`),
      look?.pattern &&
        has(`${FACTORY}/patterns/${look.pattern}.black`).then((found) =>
          found ? factory('patterns', look.pattern) : onMissing?.(`pattern ${look.pattern}`),
        ),
      skyOf(raceName),
      black(`${SCENES}/showinfo/showinfo_background_${backdrop}_01a`),
    ]);
    const groups = visibleGroups(faction);
    const { events, variables, disconnected, places } = chooseEvents(
      effectPlaces(whole, faction, groups),
      on,
    );
    // 断开的星门，船体上的灯和光片也灭了
    const hull = disconnected
      ? { ...whole, planeSets: [], spotlightSets: [], hazeSets: [] }
      : whole;
    const materials = await materialsOf(materialNames(hull, faction, look, generic));
    const recipe = buildRecipe(hull, faction, materials, { race, sky, generic, look, pattern });
    recipe.overlays = await overlaysOf(hull, groups, black);
    const folder = look?.folder ?? faction.resPathInsert;
    for (const part of [...recipe.areas, ...recipe.energy, ...recipe.decals, ...recipe.overlays]) {
      part.textures = await existing(part.textures, folder);
    }
    recipe.reflection = { ...reflectionOf(window), radius: hull.boundingSphere?.[3] };
    if (disconnected) recipe.lights = [];
    if (model.npc) {
      recipe.decals = recipe.decals.filter(({ kind }) => kind !== 'killmark');
      recipe.banners = [];
    }
    const treeAt = (path) =>
      recipes(path.toLowerCase(), async () => {
        const body = await read(path);
        if (!body) onMissing?.(path);
        return body && decodeBlack(body);
      });
    const trees = (
      await Promise.all(
        places.map(async (place) => {
          const { path } = place;
          // 算下载大小和真正打开用同一棵，清单只算一次
          const key = [path, look?.faction ?? model.faction, JSON.stringify(variables)].join('|');
          const whole = async (tree) => tree && assembleEvent(tree, variables, treeAt);
          const tree = await treeAt(path);
          return {
            ...place,
            tree: place.event ? await eventTrees(key, () => whole(tree)) : tree,
          };
        }),
      )
    ).filter(({ tree }) => tree);
    return {
      recipe,
      hulls,
      offsets,
      backdrop: backdropOf(window),
      mounts: mountsOf(hull),
      controllers: hull.controllers,
      events,
      effects: () => liveOf(trees, hull, faction, groups, variables),
      hull,
      trees,
      stillOf: (chosen) => drawable(effectsOf(chosen, hull, faction, groups, variables)),
    };
  }

  /** 贴花写的是单个子系统模型里的顶点编号，换成拼好的模型里的 */
  async function matchDecals({ recipe, hulls, offsets }, whole) {
    const used = [...new Set(recipe.decals.map((decal) => decal.part))];
    const matches = new Map(
      await Promise.all(
        used.map(async (part) => [
          part,
          matchVertices(whole, await need(hulls[part].geometryResFilePath), offsets[part]),
        ]),
      ),
    );
    recipe.decals = recipe.decals
      .map(({ part, ...decal }) => {
        const to = matches.get(part);
        const indices = [];
        for (let i = 0; i + 2 < decal.indices.length; i += 3) {
          const triangle = decal.indices.slice(i, i + 3).map((n) => to[n]);
          if (triangle.every((n) => n !== undefined)) indices.push(...triangle);
        }
        return { ...decal, indices };
      })
      .filter((decal) => decal.indices.length > 0);
  }

  const shapeOf = ({ geometry, areas }) => {
    const burnt = areas.some(({ burn }) => burn);
    return shapes([geometry, burnt].join('|'), async () =>
      decodeGeometry(await need(geometry), undefined, undefined, burnt),
    );
  };
  const rigFor = (model, recipe, own) => (model.warps && recipe.engines ? withWarp(own) : own);
  /** 检查时一样的排在一起，留最近的就够 */
  const checked = recent(2);

  /** 配方、模型和特效（`liveOf` 的结果）凑成预览要用的一份 */
  async function finish(model, { recipe, backdrop, mounts, controllers, events, ...found }, live) {
    const { data, info, rig: own } = await shapeOf(recipe);
    if (found.hulls) await matchDecals({ recipe, ...found }, await need(recipe.geometry));
    recipe.reflection.radius ||= farthest(data, info.vertices);
    const rig = rigFor(model, recipe, own);
    const start = rig && startOf(rig, controllers);
    // 灯具的配光曲线，按路径找
    const { lights } = createLive(live).read();
    const paths = [...new Set(lights.map((light) => light.profile).filter(Boolean))];
    const profiles = Object.fromEntries(
      await Promise.all(paths.map(async (path) => [path, lightProfile(await need(path))])),
    );
    const intro = introOf(decodeBlack(await need(INTRO_FILE)));
    return {
      json: {
        ...recipe,
        effects: { ...live, profiles },
        intro,
        rig: rig && { ...rig, start },
        backdrop,
        mounts,
        events,
        geometry: info,
      },
      data,
    };
  }

  const assembler = {
    /**
     * 检查用：特效只建一次，要下载的文件从刚建好的那份里找，和 `files` 一样；再走到稳定的样子。
     * @param whole 连模型一起凑出来，和 `build` 一样
     */
    async inspect(model, options, whole = false) {
      if (model.turret || model.missile) {
        const built = whole ? await assembler.build(model, options) : undefined;
        return { files: await assembler.files(model, options), built };
      }
      const found = await plan(model, options);
      const { recipe, backdrop, effects } = found;
      const { live, used, made } = await checked(effectKeyOf(model, recipe, options), async () => {
        const live = await effects();
        const running = createLive(live);
        const used = filesIn(running.read());
        running.step(0);
        return { live, used, made: running.read() };
      });
      const files = [...new Set([...filesIn([recipe, backdrop]), ...used])];
      return {
        files,
        effects: made,
        built: whole ? await finish(model, found, live) : undefined,
      };
    },

    /** 要下载的贴图和模型，不下载它们 */
    async files(model, options) {
      if (model.turret) {
        const { geometry, areaFor } = await turretPlan(model);
        return filesIn([geometry, await areaFor(1), await surroundings(model.race)]);
      }
      if (model.missile) {
        const { geometry, area } = await missilePlan(model);
        return filesIn([geometry, area, await surroundings(model)]);
      }
      const { recipe, backdrop, effects } = await plan(model, options);
      // 用的文件一样的只算一次。清单从头到尾项数不变，藏着的也在里面，刚建好的这一份就是全部
      const key = effectKeyOf(model, recipe, options);
      const more = await effectFiles(key, async () => filesIn(createLive(await effects()).read()));
      return [...new Set([...filesIn([recipe, backdrop]), ...more])];
    },

    /** 同上，加上决定贴图用多大的那几部分配方，后台下载用 */
    async needs(model, options) {
      const [files, { recipe }] = await Promise.all([
        assembler.files(model, options),
        plan(model, options),
      ]);
      const { areas, decals, pattern } = recipe;
      return { files, recipe: { areas, decals, pattern } };
    },

    /** `json` 是配方和特效，`data` 是模型（见 decode.mjs） */
    async build(model, options) {
      if (model.turret || model.missile) {
        const { json, data } = await (model.turret ? buildTurret(model) : buildMissile(model));
        const effects = {
          sources: [],
          size: 0,
          locators: new Map(),
          faction: {},
          variables: {},
          glows: PLAIN,
          gate: false,
          profiles: {},
        };
        const none = {
          energy: [],
          overlays: [],
          pattern: [],
          decals: [],
          lights: [],
          banners: [],
          logos: {},
          events: [],
        };
        const more = await surroundings(model);
        return { json: { ...none, ...more, effects, mounts: [], ...json }, data };
      }
      const found = await plan(model, options);
      return finish(model, found, await found.effects());
    },

    /** 只要实时运行的那一份，不解码模型；检查用 */
    live: async (model, options) => (await plan(model, options)).effects(),

    /**
     * 按按钮才放的特效，不带船体。
     * @param places 见 `cloudShow` 和 `fireworksShow`；没写位置的用文件自己的
     */
    async show(places) {
      const trees = await Promise.all(
        places.map(async ({ path, lasts, translation }) => {
          const { tree } = link(decodeBlack(await need(path)));
          // 单独摆在太空里的特效，下级换了个名字
          tree.objects ??= tree.effectChildren;
          for (const emitter of stillEmitters(tree)) {
            emitter.grains = grainsOf(
              emitter,
              decodeStill(await need(emitter.geometryResourcePath)),
            );
          }
          return { path, lasts, tree, translation: translation ?? tree.translation };
        }),
      );
      return { ...(await liveOf(trees, {}, {}, new Set(), {})), fresh: true, profiles: {} };
    },

    /** 一份船体配方 */
    hull: async (name) => (await hullOf({ hull: name })).hull,

    /**
     * 地图打包用：配方、船体、附带的特效树，和只算停着的样子的 `stillOf`（传要算的那几棵树）。
     * 模型由打包脚本自己读。
     */
    async outline(model, options) {
      const { recipe, hull, trees, stillOf } = await plan(model, options);
      return { recipe, hull, trees, stillOf };
    },

    /** 装在船上的一种炮台 */
    turret: (model, ship, options) => buildTurret(model, ship, options?.look),

    defaultParts: async ({ hull }) => defaultParts(await factory('hulls', hull)),
  };
  return assembler;
}
