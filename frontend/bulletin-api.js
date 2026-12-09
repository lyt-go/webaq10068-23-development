/**
 * 浏览器侧数据层：优先走 Vite 中间件提供的同源 /api（真实「公开响应」）；
 * 若页面被纯静态服务器托管、API 不可用，则回退到 localStorage 中的同构状态，
 * 领域计算与种子数据与 server/shared 保持一致。
 */
import {
  computePublicAnnouncement,
  createSeedStore,
  makeId,
} from './shared/bulletin-model.ts';

const LS_KEY = 'bulletin-reuse-store-v1';
const API_PREFIX = '/api';

let localFallback = false;

function localLoad() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.briefings) && parsed.announcement) return parsed;
    }
  } catch {
    /* 损坏的本地数据则重新播种 */
  }
  const seeded = createSeedStore();
  localSave(seeded);
  return seeded;
}

function localSave(store) {
  localStorage.setItem(LS_KEY, JSON.stringify(store));
  return store;
}

async function http(path, options = {}) {
  const res = await fetch(`${API_PREFIX}${path}`, {
    cache: 'no-store',
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) detail = body.error;
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  return res.json();
}

async function call(path, options, localImpl) {
  if (localFallback) return localImpl();
  try {
    return await http(path, options);
  } catch (err) {
    // 仅在 API 端点不存在 / 网络不可达时回退；业务错误（4xx/5xx）直接抛出
    if (err?.message && /^HTTP (404|501)$/.test(err.message)) {
      localFallback = true;
      return localImpl();
    }
    if (err instanceof TypeError || /Failed to fetch|NetworkError|Load failed/i.test(String(err?.message || err))) {
      localFallback = true;
      return localImpl();
    }
    throw err;
  }
}

function cloneSeed() {
  return JSON.parse(JSON.stringify(createSeedStore()));
}

export const bulletinApi = {
  /** 完整编辑状态（简报 + 公告文档） */
  getState() {
    return call('/state', {}, () => localLoad());
  },

  /** 对外公开载荷（已按当前许可过滤） */
  getPublicAnnouncement() {
    return call('/announcement', {}, () => computePublicAnnouncement(localLoad()));
  },

  getBriefing(id) {
    return call(`/briefings/${encodeURIComponent(id)}`, {}, () => {
      const b = localLoad().briefings.find((x) => x.id === id);
      if (!b) throw new Error('briefing-not-found');
      return b;
    });
  },

  /** 保存源稿内容 / 备注（许可状态由服务端保留，不会被内容保存覆盖） */
  saveBriefing(id, doc) {
    return call(
      `/briefings/${encodeURIComponent(id)}`,
      { method: 'PUT', body: JSON.stringify(doc) },
      () => {
        const store = localLoad();
        const b = store.briefings.find((x) => x.id === id);
        if (!b) throw new Error('briefing-not-found');
        const oldById = new Map(b.paragraphs.map((p) => [p.id, p]));
        b.paragraphs = (doc.paragraphs || []).map((p, i) => ({
          id: p.id || `p-${i + 1}`,
          html: p.html || '',
          text: p.text || '',
          format: p.format || 'p',
          reuseAllowed: oldById.get(p.id)?.reuseAllowed ?? false,
          grantedAt: oldById.get(p.id)?.grantedAt ?? null,
        }));
        if (typeof doc.title === 'string') b.title = doc.title;
        if (typeof doc.notes === 'string') b.notes = doc.notes;
        b.updatedAt = new Date().toISOString();
        localSave(store);
        return { ok: true, briefing: b };
      },
    );
  },

  /** 撤回 / 授予某个源稿段落的复用许可 */
  setPermission(sourceId, paragraphId, allowed) {
    return call(
      '/permissions',
      { method: 'POST', body: JSON.stringify({ sourceId, paragraphId, allowed }) },
      () => {
        const store = localLoad();
        const p = store.briefings.find((b) => b.id === sourceId)?.paragraphs.find((x) => x.id === paragraphId);
        if (!p) throw new Error('paragraph-not-found');
        p.reuseAllowed = allowed;
        p.grantedAt = allowed ? new Date().toISOString() : null;
        localSave(store);
        return { ok: true, permission: { sourceId, paragraphId, allowed }, public: computePublicAnnouncement(store) };
      },
    );
  },

  /** 整单保存综合公告文档（旧标签交叠保存时使用；引用仅为指针） */
  saveAnnouncement(doc) {
    return call(
      '/announcement',
      { method: 'PUT', body: JSON.stringify(doc) },
      () => {
        const store = localLoad();
        store.announcement = {
          title: doc.title || store.announcement.title,
          published: typeof doc.published === 'boolean' ? doc.published : store.announcement.published,
          updatedAt: new Date().toISOString(),
          blocks: doc.blocks || [],
        };
        localSave(store);
        return { ok: true, announcement: store.announcement, public: computePublicAnnouncement(store) };
      },
    );
  },

  addReminder(text) {
    return call(
      '/announcement/reminders',
      { method: 'POST', body: JSON.stringify({ text }) },
      () => {
        const store = localLoad();
        store.announcement.blocks.push({ kind: 'reminder', id: makeId('rem'), text });
        store.announcement.updatedAt = new Date().toISOString();
        localSave(store);
        return { ok: true, announcement: store.announcement, public: computePublicAnnouncement(store) };
      },
    );
  },

  reset() {
    return call('/reset', { method: 'POST' }, () => {
      const seeded = cloneSeed();
      localSave(seeded);
      return { ok: true, state: seeded };
    });
  },
};
