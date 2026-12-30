/** agents 模块的对外接口：其他模块只能从这里引用本模块的东西，不要深层 import 内部文件。 */
export { default as StationAgents } from './ui/StationAgents.vue';
export { default as SpaceAgents } from './ui/SpaceAgents.vue';
export { useAgents } from './ui/useAgents';
export { AGENT_MARK_LOOK } from './ui/marks';
export { AGENT_MARKS, isHidden, marksOf } from './domain/data';
export type { Agent, AgentData, AgentMark } from './domain/data';
