/** 订单列表和合同列表共用的显示格式 */

/** 星系安全等级配色：高安绿、低安橙、零安红 */
export const secColor = (security: number): string => {
  if (security >= 0.5) return 'var(--ok, #69b38a)';
  if (security > 0) return 'var(--warn, #d7a34a)';
  return 'var(--danger, #e86b63)';
};

export const formatSecurity = (security: number): string => {
  const rounded = Math.round(security * 10) / 10;
  return (rounded <= 0 ? Math.min(0, rounded) : rounded).toFixed(1);
};

/** 剩余时间（毫秒）→ `3d 4h` / `4h 5m` / `5m`；已过期是 0，算不出是 — */
export const formatLeft = (left: number): string => {
  if (!Number.isFinite(left)) return '—';
  if (left <= 0) return '0';
  const days = Math.floor(left / 86_400_000);
  const hours = Math.floor((left % 86_400_000) / 3_600_000);
  if (days > 0) return `${days}d ${hours}h`;
  const minutes = Math.floor((left % 3_600_000) / 60_000);
  return hours > 0 ? `${hours}h ${minutes}m` : `${minutes}m`;
};
