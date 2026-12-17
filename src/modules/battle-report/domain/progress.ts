/** 长任务当前在做哪一步 */
export type ProgressStage = 'kill' | 'window' | 'zkillPages' | 'values' | 'track' | 'labels';

export interface ProgressInfo {
  stage: ProgressStage;
  done: number;
  /** 总量不知道时为空；追踪各方时会随着发现变大 */
  total?: number;
  /** 累计取到的击杀数 */
  kills?: number;
  /** 只放星系名/ID 之类的数据，句子由界面拼 */
  label?: string;
}

export type OnProgress = (info: ProgressInfo) => void;

/** 嵌在别的步骤里的取数：估价很快，不让它一闪一闪地盖掉外层的进度 */
export const withoutValues = (onProgress?: OnProgress): OnProgress | undefined =>
  onProgress &&
  ((info) => {
    if (info.stage !== 'values') onProgress(info);
  });
