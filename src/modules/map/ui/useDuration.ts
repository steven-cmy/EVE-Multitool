import { useI18n } from 'vue-i18n';

/** 秒数写成“x 秒 / x 分 / x 小时 x 分” */
export function useDuration() {
  const i18n = useI18n();
  return (seconds: number): string => {
    const total = Math.round(seconds);
    if (total < 60) return i18n.t('map.route.seconds', { seconds: total });
    const minutes = Math.round(total / 60);
    return minutes < 60
      ? i18n.t('map.route.minutes', { minutes })
      : i18n.t('map.jump.duration', { hours: Math.floor(minutes / 60), minutes: minutes % 60 });
  };
}
