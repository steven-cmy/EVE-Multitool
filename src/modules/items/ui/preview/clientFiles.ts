/** 从后端取客户端资源；清单在页面里只读一次，谁要用都从这里取 */
import { modelsBase } from '@/core/backend/models';
import { report } from './downloads';
import { createSource } from './source';

export const source = createSource(modelsBase, undefined, report);
