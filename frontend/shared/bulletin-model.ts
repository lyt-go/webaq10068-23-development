/**
 * 综合公告 · 段落复用权限 —— 共享领域模型（浏览器与 Vite 中间件共用）。
 *
 * 核心不变量：
 *  - 每份本机简报（源稿）由若干段落组成，每个段落带独立的「段落复用许可」
 *    （reuseAllowed）。许可按「源稿 + 段落」逐段授予 / 撤回。
 *  - 综合公告只保存对源稿段落的引用（source 块）与编辑自写提醒（reminder 块），
 *    不复制源稿正文。
 *  - 对外公开载荷 computePublicAnnouncement() 在读取时按当前许可实时过滤：
 *    只有仍可复用（reuseAllowed === true）的源稿段落才会进入公开数据；
 *    自写提醒始终保留；编辑备注（notes）永不进入公开载荷。
 */

export type ParagraphFormat = 'p' | 'em' | 'strong'

export interface SourceParagraph {
  /** 段落在源稿内的稳定 id */
  id: string
  /** 获准复用的正文片段（仅含 bulletin.js 白名单标签 P/EM/STRONG/BR） */
  html: string
  /** 纯文本，用于检索 / 对照 / 数据校验 */
  text: string
  /** 获准的呈现格式（对应白名单内的主标签） */
  format: ParagraphFormat
  /** 单独的段落复用许可：true = 已获准复用 */
  reuseAllowed: boolean
  /** 最近一次授予许可的时间（ISO），撤回后为 null */
  grantedAt: string | null
}

export interface Briefing {
  /** 源稿稳定标识：'A' / 'B' …… 同时用于独立公告地址 ?id=A */
  id: string
  /** 页面标题，如「现场简报 A」 */
  title: string
  /** 来源标记文案，如「源稿 A」 */
  sourceLabel: string
  /** 编辑备注：只保留在原编辑台（desk.html），不对外传播 */
  notes: string
  updatedAt: string
  paragraphs: SourceParagraph[]
}

export interface SourceBlock {
  kind: 'source'
  /** 公告内块实例 id */
  id: string
  sourceId: string
  paragraphId: string
}

export interface ReminderBlock {
  kind: 'reminder'
  id: string
  text: string
}

export type AnnouncementBlock = SourceBlock | ReminderBlock

export interface Announcement {
  title: string
  published: boolean
  updatedAt: string
  blocks: AnnouncementBlock[]
}

export interface BulletinStore {
  briefings: Briefing[]
  announcement: Announcement
}

/** 对外公开载荷中的源稿段落块（已按许可过滤） */
export interface PublicSourceBlock {
  kind: 'source'
  blockId: string
  sourceId: string
  sourceLabel: string
  /** 来源标记完整文案：「来源：源稿 A」 */
  marker: string
  paragraphId: string
  text: string
  html: string
  format: ParagraphFormat
}

export interface PublicReminderBlock {
  kind: 'reminder'
  id: string
  text: string
}

export type PublicBlock = PublicSourceBlock | PublicReminderBlock

export interface PublicAnnouncement {
  title: string
  published: boolean
  updatedAt: string
  /** 仅包含仍可复用的源稿段落 + 自写提醒 */
  blocks: PublicBlock[]
  /** 本次被许可过滤掉的源稿引用数量（便于诊断，不影响页面） */
  filteredOut: number
}

/** 两段「同文」的路况提示：A、B 两份源稿保存完全相同的正文。 */
export const SHARED_ROAD_TIP_HTML =
  '<p><strong>路况提示：</strong>北岭山路 K3+200 路段今日 08:00 至 18:00 进行边坡养护，双向临时管制；过往车辆请绕行东环便道，减速慢行并服从现场指挥。</p>'

export const SHARED_ROAD_TIP_TEXT =
  '路况提示：北岭山路 K3+200 路段今日 08:00 至 18:00 进行边坡养护，双向临时管制；过往车辆请绕行东环便道，减速慢行并服从现场指挥。'

const SEED_UPDATED = '2026-12-09T07:05:00+08:00'
const SEED_GRANTED = '2026-12-08T18:30:00+08:00'
const SEED_ANNOUNCEMENT_UPDATED = '2026-12-09T07:30:00+08:00'

/** 构造一份全新的示例场景（深拷贝，调用方可自由修改）。 */
export function createSeedStore(): BulletinStore {
  return {
    briefings: [
      {
        id: 'A',
        title: '现场简报 A · 北岭片区',
        sourceLabel: '源稿 A',
        notes:
          '编辑备注（仅留在原编辑台）：A 稿由值班编辑核对交管联播数据，管制时段以 12 月 9 日早间通告为准；该段获准在综合公告中复用，转载时须保留来源标记。',
        updatedAt: SEED_UPDATED,
        paragraphs: [
          {
            id: 'a-open',
            html: '<p>北岭步道今日正常开放，沿线观景平台与休息点已完成检修。</p>',
            text: '北岭步道今日正常开放，沿线观景平台与休息点已完成检修。',
            format: 'p',
            reuseAllowed: true,
            grantedAt: SEED_GRANTED,
          },
          {
            id: 'tip-road',
            html: SHARED_ROAD_TIP_HTML,
            text: SHARED_ROAD_TIP_TEXT,
            format: 'strong',
            reuseAllowed: true,
            grantedAt: SEED_GRANTED,
          },
        ],
      },
      {
        id: 'B',
        title: '现场简报 B · 东环片区',
        sourceLabel: '源稿 B',
        notes:
          '编辑备注（仅留在原编辑台）：B 稿信息来自街道办值守群，绕行便道宽度有限，大型车辆请改走北环；同文路况提示与 A 稿互为对照。',
        updatedAt: SEED_UPDATED,
        paragraphs: [
          {
            id: 'b-market',
            html: '<p>东环便民市场今日延长营业至 21:00，周边临时停车位同步开放。</p>',
            text: '东环便民市场今日延长营业至 21:00，周边临时停车位同步开放。',
            format: 'p',
            reuseAllowed: true,
            grantedAt: SEED_GRANTED,
          },
          {
            id: 'tip-road',
            html: SHARED_ROAD_TIP_HTML,
            text: SHARED_ROAD_TIP_TEXT,
            format: 'strong',
            reuseAllowed: true,
            grantedAt: SEED_GRANTED,
          },
        ],
      },
    ],
    announcement: {
      title: '综合公告：北岭片区出行与开放提示',
      published: true,
      updatedAt: SEED_ANNOUNCEMENT_UPDATED,
      blocks: [
        { kind: 'source', id: 'blk-a-tip-road', sourceId: 'A', paragraphId: 'tip-road' },
        { kind: 'source', id: 'blk-b-tip-road', sourceId: 'B', paragraphId: 'tip-road' },
        {
          kind: 'reminder',
          id: 'rem-seed-1',
          text: '请出行市民提前规划路线，途经管制路段时关注现场最新指引。',
        },
      ],
    },
  }
}

export function findBriefing(store: BulletinStore, sourceId: string): Briefing | undefined {
  return store.briefings.find((b) => b.id === sourceId)
}

export function findParagraph(
  briefing: Briefing | undefined,
  paragraphId: string,
): SourceParagraph | undefined {
  return briefing?.paragraphs.find((p) => p.id === paragraphId)
}

/**
 * 计算对外公开载荷：源稿引用仅在段落当前仍获准复用时保留；
 * 自写提醒无条件保留；编辑备注不参与。
 */
export function computePublicAnnouncement(store: BulletinStore): PublicAnnouncement {
  const blocks: PublicBlock[] = []
  let filteredOut = 0

  for (const block of store.announcement.blocks) {
    if (block.kind === 'reminder') {
      blocks.push({ kind: 'reminder', id: block.id, text: block.text })
      continue
    }
    const briefing = findBriefing(store, block.sourceId)
    const paragraph = findParagraph(briefing, block.paragraphId)
    if (!briefing || !paragraph) {
      filteredOut += 1
      continue
    }
    if (!paragraph.reuseAllowed) {
      // 许可已撤回：该段不进入对外实际收到的数据
      filteredOut += 1
      continue
    }
    blocks.push({
      kind: 'source',
      blockId: block.id,
      sourceId: briefing.id,
      sourceLabel: briefing.sourceLabel,
      marker: `来源：${briefing.sourceLabel}`,
      paragraphId: paragraph.id,
      text: paragraph.text,
      html: paragraph.html,
      format: paragraph.format,
    })
  }

  return {
    title: store.announcement.title,
    published: store.announcement.published,
    updatedAt: store.announcement.updatedAt,
    blocks,
    filteredOut,
  }
}

/** 生成块 / 提醒 id。 */
export function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}
