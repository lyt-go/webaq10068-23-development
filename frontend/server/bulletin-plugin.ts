/**
 * 本机综合公告数据 API（Vite dev / preview 中间件）。
 *
 * 为什么需要它：撤回段落复用许可必须立刻反映到「对外页面实际收到的公开响应」，
 * 而编辑台存在多个标签页交叠保存（旧标签持有的是打开时的旧文档）。服务端统一
 * 持久化简报 / 公告，并在每次读取 /api/announcement 时按当前许可实时过滤，
 * 因此旧标签用旧文档整单保存也无法让已撤回的 A 段重新进入公开载荷。
 *
 * 数据落在本地 JSON 文件（默认 frontend/.runtime/bulletin-store.json），
 * 首次启动用 shared/bulletin-model.ts 的示例场景播种。
 */
import type { Plugin } from 'vite'
import type { IncomingMessage, ServerResponse } from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {
  computePublicAnnouncement,
  createSeedStore,
  makeId,
  type Announcement,
  type AnnouncementBlock,
  type BulletinStore,
  type SourceParagraph,
} from '../shared/bulletin-model'

const STORE_FILE =
  process.env.BULLETIN_STORE_FILE || path.join(process.cwd(), '.runtime', 'bulletin-store.json')
const MAX_BODY_BYTES = 2 * 1024 * 1024

interface MiddlewareHost {
  use: (handler: (req: IncomingMessage, res: ServerResponse, next: () => void) => void) => void
}

let store: BulletinStore | null = null

function seedStore(): BulletinStore {
  return createSeedStore()
}

function persist(next: BulletinStore): void {
  fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true })
  const tmp = `${STORE_FILE}.tmp-${process.pid}`
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2), 'utf8')
  fs.renameSync(tmp, STORE_FILE)
}

function loadStore(): BulletinStore {
  if (store) return store
  try {
    const raw = fs.readFileSync(STORE_FILE, 'utf8')
    const parsed = JSON.parse(raw) as BulletinStore
    if (!parsed || !Array.isArray(parsed.briefings) || !parsed.announcement || !Array.isArray(parsed.announcement.blocks)) {
      throw new Error('bulletin store shape invalid')
    }
    store = parsed
  } catch {
    store = seedStore()
    try {
      persist(store)
    } catch {
      /* 只读环境下退化为内存种子，API 仍可计算 */
    }
  }
  return store
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Bulletin-Store', 'local-api')
  res.end(body)
}

function readJsonBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer | string) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      size += buf.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(buf)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      if (!raw.trim()) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(raw) as unknown)
      } catch (err) {
        reject(err instanceof Error ? err : new Error('JSON 解析失败'))
      }
    })
    req.on('error', reject)
  })
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function normalizeParagraphs(input: unknown): Array<Pick<SourceParagraph, 'id' | 'html' | 'text' | 'format'>> {
  if (!Array.isArray(input)) return []
  return input
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item, index) => ({
      id: typeof item.id === 'string' && item.id ? item.id : `p-${index + 1}`,
      html: typeof item.html === 'string' ? item.html : typeof item.text === 'string' ? item.text : '',
      text: typeof item.text === 'string' ? item.text : '',
      format: item.format === 'em' || item.format === 'strong' ? item.format : 'p',
    }))
}

function normalizeBlocks(input: unknown): AnnouncementBlock[] {
  if (!Array.isArray(input)) return []
  return input
    .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
    .map((item) => {
      if (item.kind === 'reminder') {
        return {
          kind: 'reminder' as const,
          id: typeof item.id === 'string' && item.id ? item.id : makeId('rem'),
          text: typeof item.text === 'string' ? item.text : '',
        }
      }
      return {
        kind: 'source' as const,
        id: typeof item.id === 'string' && item.id ? item.id : makeId('blk'),
        sourceId: typeof item.sourceId === 'string' ? item.sourceId : '',
        paragraphId: typeof item.paragraphId === 'string' ? item.paragraphId : '',
      }
    })
    .filter((block) => (block.kind === 'reminder' ? block.text.trim() !== '' : block.sourceId && block.paragraphId))
}

interface RouteContext {
  req: IncomingMessage
  res: ServerResponse
  url: URL
  params: Record<string, string>
}

type RouteHandler = (ctx: RouteContext) => Promise<void> | void

interface Route {
  method: string
  pattern: RegExp
  keys: string[]
  handle: RouteHandler
}

function compile(method: string, pathPattern: string, handle: RouteHandler): Route {
  const keys: string[] = []
  const regexSource = pathPattern.replace(/:[^/]+/g, (token) => {
    keys.push(token.slice(1))
    return '([^/]+)'
  })
  return { method, pattern: new RegExp(`^${regexSource}$`), keys, handle }
}

function buildRoutes(): Route[] {
  return [
    compile('GET', '/api/health', ({ res }) => {
      sendJson(res, 200, { ok: true, service: 'bulletin-paragraph-reuse' })
    }),

    compile('POST', '/api/reset', ({ res }) => {
      const next = seedStore()
      store = next
      persist(next)
      sendJson(res, 200, { ok: true, state: next })
    }),

    compile('GET', '/api/state', ({ res }) => {
      sendJson(res, 200, loadStore())
    }),

    // 对外公开响应：始终返回按当前许可实时过滤后的公告数据
    compile('GET', '/api/announcement', ({ res }) => {
      sendJson(res, 200, computePublicAnnouncement(loadStore()))
    }),

    // 兼容以静态数据文件名方式订阅公开载荷的检查
    compile('GET', '/announcement.json', ({ res }) => {
      sendJson(res, 200, computePublicAnnouncement(loadStore()))
    }),

    compile('GET', '/api/briefings', ({ res }) => {
      const s = loadStore()
      sendJson(
        res,
        200,
        s.briefings.map((b) => ({
          id: b.id,
          title: b.title,
          sourceLabel: b.sourceLabel,
          updatedAt: b.updatedAt,
          paragraphCount: b.paragraphs.length,
          reusableCount: b.paragraphs.filter((p) => p.reuseAllowed).length,
        })),
      )
    }),

    compile('GET', '/api/briefings/:id', ({ res, params }) => {
      const briefing = loadStore().briefings.find((b) => b.id === params.id)
      if (!briefing) {
        sendJson(res, 404, { error: 'briefing-not-found', id: params.id })
        return
      }
      sendJson(res, 200, briefing)
    }),

    // 原编辑台保存源稿：只更新内容与备注；段落复用许可由 /api/permissions
    // 单独管理，内容编辑（含旧标签整单保存）不会覆盖许可状态。
    compile('PUT', '/api/briefings/:id', async ({ req, res, params }) => {
      const body = asRecord(await readJsonBody(req))
      const s = loadStore()
      const briefing = s.briefings.find((b) => b.id === params.id)
      if (!briefing) {
        sendJson(res, 404, { error: 'briefing-not-found', id: params.id })
        return
      }
      const incoming = normalizeParagraphs(body.paragraphs)
      const existingById = new Map(briefing.paragraphs.map((p) => [p.id, p]))
      briefing.paragraphs = incoming.map((p) => {
        const old = existingById.get(p.id)
        return {
          id: p.id,
          html: p.html,
          text: p.text || p.html.replace(/<[^>]*>/g, ''),
          format: p.format,
          reuseAllowed: old?.reuseAllowed ?? false,
          grantedAt: old?.grantedAt ?? null,
        }
      })
      if (typeof body.title === 'string' && body.title.trim()) briefing.title = body.title.trim()
      if (typeof body.notes === 'string') briefing.notes = body.notes
      briefing.updatedAt = new Date().toISOString()
      persist(s)
      sendJson(res, 200, { ok: true, briefing })
    }),

    // 段落复用许可的唯一写入口（新版综合公告编辑台调用）
    compile('POST', '/api/permissions', async ({ req, res }) => {
      const body = asRecord(await readJsonBody(req))
      const sourceId = typeof body.sourceId === 'string' ? body.sourceId : ''
      const paragraphId = typeof body.paragraphId === 'string' ? body.paragraphId : ''
      const allowed = body.allowed === true
      const s = loadStore()
      const briefing = s.briefings.find((b) => b.id === sourceId)
      const paragraph = briefing?.paragraphs.find((p) => p.id === paragraphId)
      if (!briefing || !paragraph) {
        sendJson(res, 404, { error: 'paragraph-not-found', sourceId, paragraphId })
        return
      }
      paragraph.reuseAllowed = allowed
      paragraph.grantedAt = allowed ? new Date().toISOString() : null
      briefing.updatedAt = new Date().toISOString()
      persist(s)
      sendJson(res, 200, {
        ok: true,
        permission: { sourceId, paragraphId, allowed, grantedAt: paragraph.grantedAt },
        public: computePublicAnnouncement(s),
      })
    }),

    // 保存综合公告文档（标题 / 发布状态 / 块引用与提醒）。
    // 注意：块里的 source 引用只是指针，公开内容仍按许可实时过滤。
    compile('PUT', '/api/announcement', async ({ req, res }) => {
      const body = asRecord(await readJsonBody(req))
      const s = loadStore()
      const current: Announcement = s.announcement
      if (typeof body.title === 'string' && body.title.trim()) current.title = body.title.trim()
      if (typeof body.published === 'boolean') current.published = body.published
      if (Array.isArray(body.blocks)) current.blocks = normalizeBlocks(body.blocks)
      current.updatedAt = new Date().toISOString()
      persist(s)
      sendJson(res, 200, { ok: true, announcement: current, public: computePublicAnnouncement(s) })
    }),

    // 旧标签「继续保存新提醒」的轻量入口：只追加自写提醒，不动引用与许可
    compile('POST', '/api/announcement/reminders', async ({ req, res }) => {
      const body = asRecord(await readJsonBody(req))
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      if (!text) {
        sendJson(res, 400, { error: 'reminder-text-required' })
        return
      }
      const s = loadStore()
      const reminder: AnnouncementBlock = { kind: 'reminder', id: makeId('rem'), text }
      s.announcement.blocks.push(reminder)
      s.announcement.updatedAt = new Date().toISOString()
      persist(s)
      sendJson(res, 200, { ok: true, announcement: s.announcement, public: computePublicAnnouncement(s) })
    }),
  ]
}

const routes = buildRoutes()

function registerMiddleware(host: MiddlewareHost): void {
  host.use((req, res, next) => {
    const rawUrl = req.url ?? '/'
    let url: URL
    try {
      url = new URL(rawUrl, 'http://bulletin.local')
    } catch {
      next()
      return
    }
    const pathname = url.pathname

    // 只接管本功能的 API 与公开数据别名，其余交给 Vite
    const isApi = pathname.startsWith('/api/') || pathname === '/announcement.json'
    if (!isApi) {
      next()
      return
    }

    const method = (req.method || 'GET').toUpperCase()
    for (const route of routes) {
      if (route.method !== method) continue
      const match = pathname.match(route.pattern)
      if (!match) continue
      const params: Record<string, string> = {}
      route.keys.forEach((key, index) => {
        params[key] = decodeURIComponent(match[index + 1])
      })
      Promise.resolve(route.handle({ req, res, url, params })).catch((err: unknown) => {
        if (!res.headersSent) {
          sendJson(res, 500, { error: 'bulletin-api-error', detail: err instanceof Error ? err.message : String(err) })
        }
      })
      return
    }

    sendJson(res, 404, { error: 'not-found', path: pathname, method })
  })
}

/** Vite 插件：dev server 与 preview server 都挂载同一套数据 API。 */
export function bulletinApiPlugin(): Plugin {
  return {
    name: 'bulletin-paragraph-reuse-api',
    configureServer(server) {
      registerMiddleware(server.middlewares as unknown as MiddlewareHost)
    },
    configurePreviewServer(server) {
      registerMiddleware(server.middlewares as unknown as MiddlewareHost)
    },
  }
}
