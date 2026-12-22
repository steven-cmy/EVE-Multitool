import { ref } from 'vue';

/** “刷新订单”的信号：设置菜单里点一下加一，订单列表监听它重新加载 */
export const orderRefreshTick = ref(0);
export const refreshOrders = (): void => {
  orderRefreshTick.value += 1;
};
