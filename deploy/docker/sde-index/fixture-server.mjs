// 假的 sde.evetech.net：只用来离线跑生成脚本和入口脚本的测试。
// 选项：release（返回的版本）、failFile（让这个文件返回 500）、shortTypes（物品数不够，触发数量检查）。
import http from 'node:http';

const lines = (count, make) =>
  Array.from({ length: count }, (_, i) => JSON.stringify(make(i))).join('\n') + '\n';

export const startFixture = async ({ release = '2026-12-01', failFile = '', shortTypes = false, port = 0, host = '127.0.0.1' } = {}) => {
  const state = { release, failFile, shortTypes, counts: {} };
  const files = {
    groups: () => lines(20, (i) => ({ groupID: i + 1, categoryID: i === 0 ? 6 : i === 1 ? 7 : 4, name: { en: `G${i + 1}` } })),
    dogmaEffects: () => lines(3, (i) => ({ effectID: i + 1, name: `e${i}` })),
    dogmaAttributes: () =>
      lines(3, (i) => ({ attributeID: 100 + i, name: ['canFitShipGroup01', 'canFitShipType1', 'isCapitalSize'][i] })),
    marketGroups: () => lines(3, (i) => ({ marketGroupID: i + 1, parentGroupID: i })),
    types: () =>
      lines(state.shortTypes ? 50 : 10050, (i) => ({
        typeID: i + 1,
        groupID: (i % 3) + 1,
        published: true,
        name: { en: `Type ${i + 1}`, zh: `物品${i + 1}` },
        marketGroupID: 1,
        raceID: 1,
        factionID: 500001,
      })),
    typeMaterials: () => lines(1, () => ({ typeID: 1, materials: [{ materialTypeID: 34, quantity: 10 }] })),
    typeDogma: () => lines(5, (i) => ({ typeID: i + 1, dogmaAttributes: [{ attributeID: 4, value: 1 }], dogmaEffects: [{ effectID: 1 }] })),
    mapSolarSystems: () =>
      lines(4100, (i) => ({
        solarSystemID: 30000001 + i,
        regionID: 10000001 + (i % 60),
        securityStatus: 0.5,
        name: { en: `Sys${i}` },
        position: { x: i * 1e15, y: 0, z: 0 },
      })) +
      lines(2100, (i) => ({
        solarSystemID: 31000001 + i,
        constellationID: 21000001,
        regionID: 11000001,
        securityStatus: -0.99,
        name: { en: `J${100001 + i}` },
        position: { x: i * 1e15, y: 0, z: 1e19 },
      })),
    mapSecondarySuns: () => lines(1, () => ({ solarSystemID: 31000001, effectBeaconTypeID: 1 })),
    factions: () => lines(1, () => ({ factionID: 500024, name: { en: 'Drifters' } })),
    landmarks: () =>
      lines(1, () => ({ landmarkID: 1, name: { en: 'Void' }, description: { en: 'Empty' }, position: { x: 0, y: 9e16, z: 0 } })),
    mapStars: () => lines(1, () => ({ solarSystemID: 31000001, typeID: 6 })),
    controlTowerResources: () => lines(1, () => ({ typeID: 16213, resources: [] })),
    npcStations: () => lines(1, () => ({ stationID: 60000001, solarSystemID: 30000001, orbitID: 40000001 })),
    stationOperations: () => lines(1, () => ({ operationID: 1, services: [5] })),
    npcCorporations: () => lines(1, () => ({ corporationID: 1000001, factionID: 500024 })),
    metaGroups: () => lines(1, () => ({ metaGroupID: 1, name: { en: 'Tech I' } })),
    npcCharacters: () =>
      lines(10050, (i) => ({
        characterID: 3000001 + i,
        corporationID: 1000001,
        locationID: 60000001,
        name: { en: 'Agent' },
        agent: { agentTypeID: 2, divisionID: 18, level: 1 },
      })),
    agentsInSpace: () => lines(110, (i) => ({ agentID: 3000001 + i, dungeonID: 1 + i, solarSystemID: 30000001 })),
    npcCorporationDivisions: () => lines(1, () => ({ divisionID: 18, name: { en: 'R&D' } })),
    epicArcs: () =>
      lines(16, (i) => ({ epicArcID: 1 + i, name: { en: 'Arc' }, missions: [{ missionID: 1, agentID: 3000001 }] })),
    // 真实数据里有 U+2028（JSON 里合法），不能当换行
    missions: () => lines(1, () => ({ missionID: 1, name: { en: 'Mission' }, messages: { en: 'a\u2028b' } })),
    dungeons: () => lines(1, () => ({ dungeonID: 1, archetypeID: 24, name: { en: 'Site' } })),
    archetypes: () => lines(1, () => ({ archetypeID: 24, title: { en: 'Combat Sites' } })),
    contrabandTypes: () => lines(1, () => ({ typeID: 1, factions: [] })),
    mapStargates: () => lines(1100, (i) => ({ solarSystemID: 30000001 + i, destination: { solarSystemID: 30000002 + i } })),
    mapConstellations: () => lines(1, () => ({ constellationID: 20000001 })),
    mapRegions: () => lines(1, () => ({ regionID: 10000001 })),
    graphics: () => lines(1, () => ({ graphicID: 1, sofHullName: 'h', sofFactionName: 'f', sofRaceName: 'r' })),
    skins: () => lines(1, () => ({ skinID: 1, skinMaterialID: 1, types: [1], visibleTranquility: true })),
    skinLicenses: () => lines(1, () => ({ licenseTypeID: 2, skinID: 1 })),
    skinMaterials: () => lines(1, () => ({ skinMaterialID: 1, materialSetID: 1, displayName: { en: 'S' } })),
    graphicMaterialSets: () => lines(1, () => ({ materialSetID: 1, sofFactionName: 'f' })),
    dynamicItemAttributes: () => lines(1, () => ({ typeID: 1, inputOutputMapping: [] })),
    races: () => lines(1, () => ({ raceID: 1, name: { en: 'Caldari' }, skills: {} })),
    blueprints: () =>
      lines(2, (i) => ({
        blueprintTypeID: 20000 + i,
        activities: { manufacturing: { products: [{ typeID: i + 1, quantity: 1 }], materials: [{ typeID: 3, quantity: 1 }] } },
      })),
    mapPlanets: () => lines(50100, (i) => ({ solarSystemID: 30000001 + (i % 4100), typeID: 11 + (i % 5) })),
  };
  const server = http.createServer((req, res) => {
    state.counts[req.url] = (state.counts[req.url] || 0) + 1;
    if (req.url === '/tranquility/latest/') {
      res.setHeader('content-type', 'application/json');
      return res.end(JSON.stringify({ release: state.release, buildNumber: 3000000 }));
    }
    const match = req.url.match(/^\/tranquility\/([^/]+)\/([A-Za-z]+)\.jsonl$/);
    if (!match || !files[match[2]]) {
      res.statusCode = 404;
      return res.end('not found');
    }
    if (match[2] === state.failFile) {
      res.statusCode = 500;
      return res.end('fail');
    }
    res.end(files[match[2]]());
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  state.base = `http://127.0.0.1:${server.address().port}`;
  state.close = () => new Promise((resolve) => server.close(resolve));
  state.requests = () => Object.values(state.counts).reduce((sum, n) => sum + n, 0);
  return state;
};
