/** market 模块的对外接口：其他模块只能从这里引用本模块的东西，不要深层 import 内部文件。 */
export { buildBook, type OrderBook } from './domain/depth';
export { locationScope, stationScope } from './domain/orderScope';
export { default as OrderSettingsPanel } from './ui/OrderSettingsPanel.vue';
export { default as TypeMarketPanel } from './ui/TypeMarketPanel.vue';
export { isMarketTradable } from './ui/tradable';
