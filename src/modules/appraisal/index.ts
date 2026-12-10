/** appraisal 模块的对外接口：其他模块只能从这里引用本模块的东西，不要深层 import 内部文件。 */
export { parseLines } from './domain/parse';
export { resolveLines } from './domain/resolve';
