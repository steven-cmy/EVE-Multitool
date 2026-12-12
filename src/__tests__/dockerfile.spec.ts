import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// 容器里 localhost 可能先解析成 ::1，而 nginx 只监听 IPv4：健康检查必须直连 127.0.0.1
describe('web Dockerfile', () => {
  it('HEALTHCHECK 用 127.0.0.1，不用 localhost', () => {
    const text = readFileSync('Dockerfile', 'utf8')
    const hc = text.match(/^HEALTHCHECK[\s\S]*?(?=^\S)/m)?.[0] ?? ''
    expect(hc).toContain('http://127.0.0.1/')
    expect(hc).not.toMatch(/localhost/)
  })
})
