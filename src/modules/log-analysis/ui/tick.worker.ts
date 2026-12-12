/** 每秒给主线程一个节拍。专用 Worker 里的定时器不像后台标签页的页面定时器那样被浏览器降频。 */
let timer: ReturnType<typeof setInterval> | undefined;
self.onmessage = (e: MessageEvent<'start' | 'stop'>) => {
  if (timer) clearInterval(timer);
  timer = e.data === 'start' ? setInterval(() => self.postMessage(1), 1000) : undefined;
};
