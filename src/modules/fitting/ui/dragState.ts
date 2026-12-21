import { shallowRef } from 'vue';
import type { RackKind } from '@/modules/fitting/domain/model';

/** 正在拖拽的装备：dragover 期间读不到 dataTransfer 内容，所以另存一份 */
export interface FitDrag {
  source: 'outside' | 'ring';
  typeID: number;
  categoryID?: number;
  slotKind?: RackKind;
  fromKind?: RackKind;
  fromIndex?: number;
}

export const fitDrag = shallowRef<FitDrag>();

export const endFitDrag = () => {
  fitDrag.value = undefined;
  window.removeEventListener('dragend', endFitDrag);
  window.removeEventListener('drop', endFitDrag);
};

export const startFitDrag = (drag: FitDrag) => {
  fitDrag.value = drag;
  window.addEventListener('dragend', endFitDrag);
  window.addEventListener('drop', endFitDrag);
};
