/** 游戏里的数量缩写：3.08M、22.00K、7,700 */
export const formatCompactQuantity = (value: number): string => {
  if (value >= 1_000_000) {
    return `${(value / 1_000_000).toFixed(2)}M`;
  }
  if (value >= 10_000) {
    return `${(value / 1_000).toFixed(2)}K`;
  }
  return value.toLocaleString('en-US');
};

/** 游戏里的时长：02:40:00 / 1D 02:40:00 */
export const formatJobDuration = (seconds: number): string => {
  const total = Math.max(0, Math.round(seconds));
  const days = Math.floor(total / 86_400);
  const rest = total % 86_400;
  const hh = String(Math.floor(rest / 3600)).padStart(2, '0');
  const mm = String(Math.floor((rest % 3600) / 60)).padStart(2, '0');
  const ss = String(rest % 60).padStart(2, '0');
  return days > 0 ? `${days}D ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
};
