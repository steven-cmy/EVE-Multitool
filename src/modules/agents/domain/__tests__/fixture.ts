import { buildAgentData, type AgentNamesFile, type AgentsFile, type SitesFile } from '../data';

/** 空间站 60000001 在吉他，60000002 在 30000144，60000009 查不到；两处信标都在 30000145 */
export const AGENTS: AgentsFile = {
  release: 'r1',
  agents: [
    [1, 100, 60000001, 4, 22, 2, 0],
    [2, 100, 60000001, 2, 22, 2, 1],
    [3, 100, 60000001, 3, 18, 4, 0],
    [4, 101, 60000001, 1, 18, 4, 1],
    [5, 101, 60000001, 4, 24, 8, 0],
    [6, 101, 60000002, 1, 24, 9, 1],
    [7, 100, -500, 1, 24, 10, 0],
    [8, 100, -500, 1, 24, 3, 0],
    [9, 100, -501, 2, 24, 2, 0],
    [10, 100, 60000009, 2, 24, 2, 0],
    [11, 100, 60000002, 5, 24, 99, 0],
  ],
  corporations: [
    [100, 500001],
    [101, 500002],
  ],
  divisions: [
    [18, { en: 'R&D', zh: '研发' }],
    [22, { en: 'Distribution', zh: '流通' }],
    [24, { en: 'Security', zh: '安全' }],
  ],
  sites: [
    [500, 30000145],
    [501, 30000145],
  ],
  research: [
    [3, 11448, 11450],
    [4, 11450],
  ],
  fields: [
    [11448, 20415, { en: 'Electromagnetic Physics', zh: '电磁物理学' }],
    [11450, 0, { en: 'Astronautic Engineering', zh: '空间航行工程学' }],
  ],
  names: [[2, { de: 'Zwei' }]],
};
export const NAMES: AgentNamesFile = {
  release: 'r1',
  names: AGENTS.agents.map(([id]) => `Agent ${id}`),
};
export const SITES: SitesFile = {
  client: 1,
  sites: { 500: { name: { en: 'Rusty Ridge Mine', zh: '锈脊矿脉' }, scan: true } },
};
export const systemOf = (id: number) =>
  ({ 60000001: 30000142, 60000002: 30000144 })[id] as number | undefined;

export const agentData = (lang = 'en') => buildAgentData(AGENTS, NAMES, SITES, lang, systemOf);
