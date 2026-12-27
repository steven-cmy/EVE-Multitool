import { shallowRef } from 'vue';
import type { BayStack } from '@/modules/fitting/domain/bayDrag';
import type { RackKind } from '@/modules/fitting/domain/model';

/** 正在拖拽的装备：dragover 期间读不到 dataTransfer 内容，所以另存一份 */
export interface FitDrag {
  source: 'outside' | 'ring' | 'bay';
  typeID: number;
  categoryID?: number;
  slotKind?: RackKind;
  fromKind?: RackKind;
  fromIndex?: number;
  /** 从货柜、无人机舱等拖出来的那一叠 */
  stack?: BayStack;
}

export const fitDrag = shallowRef<FitDrag>();

/** 鼠标停在装备浏览器的哪件装备上：右侧预览装上后的属性 */
export const fitHover = shallowRef<FitDrag>();

/** 从各舱拖出物品时，鼠标旁边显示松手后的结果 */
export interface DragHint {
  text: string;
  tone: 'ok' | 'keep' | 'remove';
}
export const dragHint = shallowRef<DragHint>();
export const dragPoint = shallowRef({ x: 0, y: 0 });

export const endFitDrag = () => {
  fitDrag.value = undefined;
  window.removeEventListener('dragend', endFitDrag);
  window.removeEventListener('drop', endFitDrag);
};

export const startFitDrag = (drag: FitDrag) => {
  fitDrag.value = drag;
  fitHover.value = undefined;
  window.addEventListener('dragend', endFitDrag);
  window.addEventListener('drop', endFitDrag);
};

/** 拖拽时只显示物品图标，不显示整行或格子底板 */
export const setIconDragImage = (event: DragEvent, icon: string) => {
  if (!icon || !event.dataTransfer) {
    return;
  }
  const image = new Image();
  image.src = icon;
  image.style.cssText =
    'position:fixed;top:-200px;left:-200px;width:40px;height:40px;pointer-events:none;';
  document.body.appendChild(image);
  event.dataTransfer.setDragImage(image, 20, 20);
  window.setTimeout(() => image.remove(), 0);
};
