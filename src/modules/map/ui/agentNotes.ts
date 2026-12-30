import { ref, watch } from 'vue';
import { AGENT_MARK_LOOK, AGENT_MARKS, type AgentMark } from '@/modules/agents';
import { NOTE_MARK } from './systemMap';

const KEY = 'map.local.agents';
const load = () => {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
};

/** 空间站的名字下面写有几个代理人；默认写。只存在这台浏览器里 */
export const agentNotes = ref(load());
watch(agentNotes, (on) => {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, '0');
  } catch {
    // 存储已满或被禁用：本次会话里仍然有效
  }
});

const tint = async (mark: AgentMark): Promise<HTMLCanvasElement> => {
  const { url, color } = AGENT_MARK_LOOK[mark];
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement('canvas');
  const size = Math.round(NOTE_MARK * Math.min(window.devicePixelRatio || 1, 2));
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d')!;
  context.drawImage(image, 0, 0, size, size);
  // 图片是白色加透明度：只在有内容的地方填颜色
  context.globalCompositeOperation = 'source-in';
  context.fillStyle = color;
  context.fillRect(0, 0, size, size);
  return canvas;
};

type TintedMarks = ReadonlyMap<AgentMark, HTMLCanvasElement>;
let tinted: Promise<TintedMarks> | undefined;
/** 染好颜色的图标，全站只染一次；读不到时不缓存 */
export const tintedMarks = (): Promise<TintedMarks> => {
  tinted ??= Promise.all(AGENT_MARKS.map(async (mark) => [mark, await tint(mark)] as const))
    .then((rows) => new Map(rows))
    .catch((error) => {
      tinted = undefined;
      throw error;
    });
  return tinted;
};
