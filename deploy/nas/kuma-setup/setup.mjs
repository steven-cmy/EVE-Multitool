// 一次性脚本：在 Uptime Kuma 里建好四条监控（可重复运行：同名的已存在就跳过，加 --update 则覆盖更新）。
// 用法（在本目录）：
//   npm install
//   node setup.mjs                 # 按提示输入 Kuma 账号、密码和运维令牌（输入不回显）
//   node setup.mjs --dry-run       # 只打印要建的监控，不连接
// 也可以用环境变量：KUMA_URL、KUMA_USER、KUMA_PASSWORD、ADMIN_TOKEN（密码和令牌不要写进文件）。
// 通知渠道不在这里建：先在 Kuma 里自己加好。新建的监控加 --notify 会挂上所有现有通知渠道；
// 已建好的监控要补通知，用 --update --notify（会按脚本设置覆盖更新，并挂上所有通知渠道）。
import readline from 'node:readline';
import { io } from 'socket.io-client';

const args = new Set(process.argv.slice(2));
const KUMA_URL = process.env.KUMA_URL || 'http://localhost:13001';
// Kuma 容器和后端在同一个 compose 网络里，直接用服务名访问运维端口
const ADMIN_STATUS_URL = process.env.ADMIN_STATUS_URL || 'http://server:8081/v1/admin/status';
const PUBLIC_HEALTH_URL = process.env.PUBLIC_HEALTH_URL || 'https://api.itworks.cc/healthz';

const ask = (question, { secret = false } = {}) =>
  new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (secret) {
      rl._writeToOutput = (text) => {
        if (text.includes(question)) rl.output.write(text);
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      if (secret) process.stdout.write('\n');
      resolve(answer.trim());
    });
  });

const base = {
  parent: null,
  method: 'GET',
  interval: 60,
  retryInterval: 60,
  resendInterval: 0,
  maxretries: 2,
  timeout: 30,
  ignoreTls: false,
  upsideDown: false,
  expiryNotification: false,
  maxredirects: 10,
  accepted_statuscodes: ['200-299'],
  dns_resolve_type: 'A',
  dns_resolve_server: '1.1.1.1',
  docker_container: '',
  docker_host: null,
  proxyId: null,
  mqttUsername: '',
  mqttPassword: '',
  mqttTopic: '',
  mqttSuccessMessage: '',
  authMethod: null,
  httpBodyEncoding: 'json',
  body: null,
  headers: null,
  keyword: '',
  invertKeyword: false,
  jsonPath: '',
  jsonPathOperator: '==',
  expectedValue: '',
  conditions: [],
  description: '',
};

const monitors = (token) => {
  const headers = JSON.stringify({ Authorization: `Bearer ${token}` });
  const query = (name, expression, description) => ({
    ...base,
    type: 'json-query',
    name,
    url: ADMIN_STATUS_URL,
    headers,
    jsonPath: expression,
    jsonPathOperator: '==',
    expectedValue: 'true',
    description,
  });
  return [
    {
      ...base,
      type: 'keyword',
      name: 'EVE 后端 · 公网可访问',
      url: PUBLIC_HEALTH_URL,
      keyword: 'ok',
      description: '经过 Cloudflare 访问 /healthz，能发现 Tunnel 或域名出问题',
    },
    query(
      'EVE 后端 · 击杀在增长',
      'moduleStatus.kills.newest > $millis() / 1000 - 900',
      '最新一条击杀在 15 分钟以内',
    ),
    query(
      'EVE 后端 · 五个星域已加载',
      '$count(moduleStatus.market.regions[loaded = true]) = 5',
      '市场五个星域都有快照',
    ),
    query(
      'EVE 后端 · 重启告警',
      'uptimeSeconds > 300',
      '服务启动后 5 分钟内为红色并通知，用来发现重启或反复重启',
    ),
  ];
};

if (args.has('--dry-run')) {
  console.log(JSON.stringify(monitors('<令牌>'), null, 2));
  process.exit(0);
}

const emit = (socket, event, ...payload) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} 超时`)), 30000);
    socket.emit(event, ...payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });

const username = process.env.KUMA_USER || (await ask('Kuma 用户名: '));
const password = process.env.KUMA_PASSWORD || (await ask('Kuma 密码: ', { secret: true }));
const token = process.env.ADMIN_TOKEN || (await ask('运维令牌 ADMIN_TOKEN: ', { secret: true }));
if (!username || !password || token.length < 24) {
  console.error('用户名、密码不能为空，运维令牌至少 24 位');
  process.exit(1);
}

const socket = io(KUMA_URL, { transports: ['websocket'], reconnection: false });
let monitorList = null;
let notifications = [];
socket.on('monitorList', (list) => (monitorList = list));
socket.on('notificationList', (list) => (notifications = list));
await new Promise((resolve, reject) => {
  socket.once('connect', resolve);
  socket.once('connect_error', (error) => reject(new Error(`连不上 ${KUMA_URL}: ${error.message}`)));
});

let login = await emit(socket, 'login', { username, password, token: '' });
if (!login.ok && login.tokenRequired) {
  const code = await ask('两步验证码: ');
  login = await emit(socket, 'login', { username, password, token: code });
}
if (!login.ok) {
  console.error(`登录失败：${login.msg}`);
  process.exit(1);
}
// 登录后服务端会推送监控列表和通知列表
for (let waited = 0; monitorList === null && waited < 100; waited += 1) {
  await new Promise((resolve) => setTimeout(resolve, 100));
}
if (monitorList === null) {
  console.error('没有收到监控列表');
  process.exit(1);
}

const notificationIDList = {};
if (args.has('--notify')) {
  for (const item of notifications) notificationIDList[item.id] = true;
}
const existing = new Map(Object.values(monitorList).map((monitor) => [monitor.name, monitor]));
let failed = false;
for (const wanted of monitors(token)) {
  const found = existing.get(wanted.name);
  const payload = { ...wanted, notificationIDList };
  try {
    if (!found) {
      const response = await emit(socket, 'add', payload);
      if (!response.ok) throw new Error(response.msg);
      console.log(`已创建：${wanted.name}（id ${response.monitorID}）`);
    } else if (args.has('--update')) {
      const response = await emit(socket, 'editMonitor', { ...found, ...payload, id: found.id });
      if (!response.ok) throw new Error(response.msg);
      console.log(`已更新：${wanted.name}`);
    } else {
      console.log(`已存在，跳过：${wanted.name}`);
    }
  } catch (error) {
    failed = true;
    console.error(`失败：${wanted.name}：${error.message}`);
  }
}
socket.close();
console.log(failed ? '有失败项，请看上面的报错。' : '完成。去看板里看四条是否变绿，并给它们加上通知渠道。');
process.exit(failed ? 1 : 0);
