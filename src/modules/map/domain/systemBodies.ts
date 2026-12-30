/**
 * 一个星系里的实体：恒星、虫洞效应恒星、行星、卫星、小行星带、星门、NPC 空间站，全部来自 SDE。
 * 只按 ID 逐条取这个星系的记录（有后端时走后端缓存），不下载整表；行星和星门先出来，卫星等随后补上。
 * 玩家建筑、信号、残骸等不在 SDE 里，这里没有。
 */
import { createLimiter } from '@/core/http/limit';
import { pickLocale, pickText } from '@/core/sde/locale';
import { CELESTIAL_WORDS, loadNpcNames, stationNames, toRoman } from '@/core/sde/npcNames';
import { getSdeRecord, getSolarSystem, getType } from '@/core/sde/queries';
import type {
  Localized,
  SdeCelestialLook,
  SdeCelestialStatistics,
  SdeLang,
  SdePlanet,
  SdePosition,
  SdeSolarSystem,
  SdeStar,
} from '@/core/sde/types';
import type { Vec3 } from '@/shared/orbit/camera';
import { loadUnlistedBodies } from '@/shared/route/universe';

export const BODY_KINDS = ['star', 'effect', 'planet', 'moon', 'belt', 'gate', 'station'] as const;
export type BodyKind = (typeof BODY_KINDS)[number];

export interface SystemBody {
  id: number;
  kind: BodyKind;
  name: string;
  typeID: number;
  typeName: string;
  position: Vec3;
  /** 半径（米） */
  radius?: number;
  /** 绕着哪个天体；恒星、星门没有 */
  parentID?: number;
  statistics?: SdeCelestialStatistics;
  star?: SdeStar['statistics'];
  /** 星门通往哪里 */
  destination?: { systemID: number; gateID: number; name: string; security: number };
  station?: {
    ownerID?: number;
    owner: string;
    services: string[];
    efficiency?: number;
    take?: number;
  };
  /** 虫洞效应的名称 */
  effect?: string;
  /** 空间站、星门：外形的半径（米）和用哪个模型 */
  model?: { radius: number; graphicID?: number };
  /** 恒星、行星、卫星：配方和两张地形花纹，都是 graphicID；有没有城市灯光 */
  look?: { recipe: number; pattern?: number; second?: number; populated?: boolean };
}

export interface SystemBodies {
  system: SdeSolarSystem;
  bodies: SystemBody[];
  /** 还有记录在路上 */
  loading: boolean;
  /** 没取到的记录数 */
  failed: number;
}

/** 卫星多的星系有一百多条记录，别一次全打给后端 */
const limiter = createLimiter(8);

const ALL_LANGS: readonly SdeLang[] = ['de', 'en', 'es', 'fr', 'ja', 'ko', 'ru', 'zh'];

const vec = ({ x, y, z }: SdePosition): Vec3 => [x, y, z];

/**
 * 读取一个星系的全部实体。每完成一批就调用一次 `onProgress`；返回值是完整结果。
 * SDE 里没有这个星系时返回 undefined；个别记录取不到时跳过并计数，不影响其它实体。
 */
export async function loadSystemBodies(
  systemID: number,
  lang: string,
  onProgress?: (state: SystemBodies) => void,
): Promise<SystemBodies | undefined> {
  const system = await getSolarSystem(systemID);
  if (!system) return undefined;
  const text = (value: Localized | undefined) => pickLocale(value, lang);
  /** 拼出来的名称（行星、卫星、空间站等）：每种语言各拼一份，悬停才能显示原文 */
  type Named = (lang: string) => string;
  const named =
    (value: Localized | undefined): Named =>
    (l) =>
      pickText(value, l);
  const show = (name: Named) =>
    pickLocale(
      Object.fromEntries((lang === 'en' ? ALL_LANGS : [lang]).map((l) => [l, name(l)])),
      lang,
    );
  const bodies: SystemBody[] = [];
  let failed = 0;

  /** 记录取失败和 SDE 里查不到都算缺一条 */
  const each = <T>(ids: readonly number[], load: (id: number) => Promise<T | undefined>) =>
    Promise.all(
      ids.map(async (id) => {
        const value = await limiter.run(() => load(id)).catch(() => undefined);
        if (value === undefined) failed++;
        return value;
      }),
    ).then((rows) => rows.filter((row) => row !== undefined) as Exclude<T, undefined>[]);
  const typeName = async (id: number | undefined) =>
    id ? text((await getType(id).catch(() => undefined))?.name) : '';
  const modelOf = async (id: number | undefined): Promise<SystemBody['model']> => {
    const type = id ? await getType(id).catch(() => undefined) : undefined;
    return type?.radius ? { radius: type.radius, graphicID: type.graphicID } : undefined;
  };
  const lookOf = ({ attributes }: { attributes?: SdeCelestialLook }): SystemBody['look'] =>
    attributes?.shaderPreset
      ? {
          recipe: attributes.shaderPreset,
          pattern: attributes.heightMap1,
          second: attributes.heightMap2,
          populated: attributes.population,
        }
      : undefined;
  const report = (loading: boolean): SystemBodies => {
    const state = { system, bodies: [...bodies], loading, failed };
    onProgress?.(state);
    return state;
  };

  const systemName = named(system.name);
  const unlisted = loadUnlistedBodies(systemID).catch(() => {
    failed++;
    return { sunIDs: [], stationIDs: [] };
  });

  const loadStar = async (id: number): Promise<SystemBody | undefined> => {
    const star = await getSdeRecord('mapStars', id);
    if (!star) return undefined;
    const recipe = (await getType(star.typeID).catch(() => undefined))?.graphicID;
    return {
      id,
      kind: 'star',
      name: show(systemName),
      typeID: star.typeID,
      typeName: await typeName(star.typeID),
      position: [0, 0, 0],
      radius: star.radius,
      star: star.statistics,
      look: recipe ? { recipe } : undefined,
    };
  };
  const planets: SdePlanet[] = [];
  const planetNames = new Map<number, Named>();
  const loadPlanet = async (id: number): Promise<SystemBody | undefined> => {
    const planet = await getSdeRecord('mapPlanets', id);
    if (!planet) return undefined;
    const name: Named = (l) =>
      pickText(planet.uniqueName, l) || `${systemName(l)} ${toRoman(planet.celestialIndex)}`;
    planets.push(planet);
    planetNames.set(id, name);
    return {
      id,
      kind: 'planet',
      name: show(name),
      typeID: planet.typeID,
      typeName: await typeName(planet.typeID),
      position: vec(planet.position),
      radius: planet.radius,
      look: lookOf(planet),
      parentID: system.starID,
      statistics: planet.statistics,
    };
  };
  const loadGate = async (id: number): Promise<SystemBody | undefined> => {
    const gate = await getSdeRecord('mapStargates', id);
    if (!gate) return undefined;
    const to = gate.destination;
    const [target, type, model] = await Promise.all([
      getSolarSystem(to.solarSystemID).catch(() => undefined),
      typeName(gate.typeID),
      modelOf(gate.typeID),
    ]);
    const targetName: Named = (l) => pickText(target?.name, l) || String(to.solarSystemID);
    return {
      id,
      kind: 'gate',
      name: show((l) => `${pickText(CELESTIAL_WORDS.gate, l)} (${targetName(l)})`),
      typeID: gate.typeID,
      typeName: type,
      position: vec(gate.position),
      model,
      destination: {
        systemID: to.solarSystemID,
        gateID: to.stargateID,
        name: target ? text(target.name) : targetName(lang),
        security: target?.securityStatus ?? 0,
      },
    };
  };
  const loadEffect = async (id: number): Promise<SystemBody | undefined> => {
    const sun = await getSdeRecord('mapSecondarySuns', id);
    if (!sun) return undefined;
    const [name, effect, type] = await Promise.all([
      typeName(sun.typeID),
      typeName(sun.effectBeaconTypeID),
      getType(sun.typeID).catch(() => undefined),
    ]);
    return {
      id,
      kind: 'effect',
      name,
      typeID: sun.typeID,
      typeName: name,
      position: vec(sun.position),
      effect,
      look: type?.graphicID ? { recipe: type.graphicID } : undefined,
    };
  };

  const first = await Promise.all([
    each(system.starID ? [system.starID] : [], loadStar),
    unlisted.then(({ sunIDs }) => each(sunIDs, loadEffect)),
    each(system.planetIDs ?? [], loadPlanet),
    each(system.stargateIDs ?? [], loadGate),
  ]);
  bodies.push(...first.flat());
  report(true);

  const orbitNames = new Map(planetNames);
  if (system.starID) orbitNames.set(system.starID, systemName);
  const stationIDs = [
    ...planets.flatMap((planet) => planet.npcStationIDs ?? []),
    ...(await unlisted).stationIDs,
  ];
  const loadOrbiting =
    (kind: 'moon' | 'belt', word: Named) =>
    async (id: number): Promise<SystemBody | undefined> => {
      const body = await getSdeRecord(kind === 'moon' ? 'mapMoons' : 'mapAsteroidBelts', id);
      if (!body) return undefined;
      const name: Named = (l) =>
        pickText(body.uniqueName, l) ||
        `${planetNames.get(body.orbitID)?.(l)} - ${word(l)} ${body.orbitIndex}`;
      orbitNames.set(id, name);
      stationIDs.push(...(body.npcStationIDs ?? []));
      return {
        id,
        kind,
        name: show(name),
        typeID: body.typeID,
        typeName: await typeName(body.typeID),
        position: vec(body.position),
        radius: body.radius,
        look: lookOf(body),
        parentID: body.orbitID,
        statistics: body.statistics,
      };
    };
  const orbiting = await Promise.all([
    each(
      planets.flatMap((planet) => planet.moonIDs ?? []),
      loadOrbiting('moon', named(CELESTIAL_WORDS.moon)),
    ),
    each(
      planets.flatMap((planet) => planet.asteroidBeltIDs ?? []),
      loadOrbiting('belt', named(CELESTIAL_WORDS.belt)),
    ),
  ]);
  bodies.push(...orbiting.flat());
  if (stationIDs.length) report(true);

  const loadStation = async (id: number): Promise<SystemBody | undefined> => {
    const station = await getSdeRecord('npcStations', id);
    if (!station) return undefined;
    const [owner, operation, type, model] = await Promise.all([
      station.ownerID
        ? getSdeRecord('npcCorporations', station.ownerID).catch(() => undefined)
        : undefined,
      station.operationID
        ? getSdeRecord('stationOperations', station.operationID).catch(() => undefined)
        : undefined,
      typeName(station.typeID),
      modelOf(station.typeID),
    ]);
    const services = await Promise.all(
      (operation?.services ?? []).map((service) =>
        getSdeRecord('stationServices', service).catch(() => undefined),
      ),
    );
    const ownerName = text(owner?.name);
    // 和市场、合同里的站名用同一份；索引里没有的（刚加的站）才自己拼
    await loadNpcNames();
    const stationName: Named = (l) => {
      const known = stationNames(id);
      if (known) return pickText(known, l);
      const orbit = (orbitNames.get(station.orbitID) ?? systemName)(l);
      const suffix = station.useOperationName ? ` ${pickText(operation?.operationName, l)}` : '';
      return `${orbit} - ${pickText(owner?.name, l)}${suffix}`;
    };
    return {
      id,
      kind: 'station',
      name: show(stationName),
      typeID: station.typeID ?? 0,
      typeName: type,
      position: vec(station.position),
      model,
      parentID: station.orbitID,
      station: {
        ownerID: station.ownerID,
        owner: ownerName,
        services: services.flatMap((service) => text(service?.serviceName) || []),
        efficiency: station.reprocessingEfficiency,
        take: station.reprocessingStationsTake,
      },
    };
  };
  bodies.push(...(await each(stationIDs, loadStation)));
  return report(false);
}
