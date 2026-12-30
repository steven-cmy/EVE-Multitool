import type { AgentMark } from '../domain/data';
import career from './marks/career_points_32px.png?url';
import epic from './marks/epic_arc_32px.png?url';
import paragon from './marks/evermark_32px.png?url';
import warfare from './marks/factional_warfare_32px.png?url';
import locator from './marks/find_member_in_role_16px.png?url';
import research from './marks/research_32px.png?url';

/**
 * 六种代理人的图标：客户端 build 3857798 的 `res:/ui/texture/eveicon/`，原样放在 marks/，文件名不变。
 * 都是白色加透明度，当遮罩用。
 */
export const AGENT_MARK_LOOK: Record<AgentMark, { url: string; color: string }> = {
  locator: { url: locator, color: '#ffb74d' },
  research: { url: research, color: '#4fd1b5' },
  career: { url: career, color: '#9ccc65' },
  warfare: { url: warfare, color: '#ef7a7a' },
  epic: { url: epic, color: '#c39bff' },
  paragon: { url: paragon, color: '#64b5f6' },
};
