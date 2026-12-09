/**
 * 综合公告对外页面控制器。
 * 页面实际收到的数据 = GET /api/announcement 的公开响应（已按当前许可过滤）。
 * 同时把载荷挂到 window.__PUBLIC_ANNOUNCEMENT_DATA__ 并写入
 * <script type="application/json" id="announcement-data">，便于从「正文实际收到
 * 的数据」与「渲染后 DOM」两侧分别核对 A / B 来源标记。
 */
import { bulletinApi } from './bulletin-api.js';
import { renderPublicAnnouncement } from './bulletin.js';
import { clockTime } from './ui.js';

const titleEl = document.querySelector('#notice-title');
const metaEl = document.querySelector('#notice-meta');
const article = document.querySelector('#public-notice');

function exposeData(data) {
  window.__PUBLIC_ANNOUNCEMENT_DATA__ = data;
  let jsonScript = document.querySelector('#announcement-data');
  if (!jsonScript) {
    jsonScript = document.createElement('script');
    jsonScript.id = 'announcement-data';
    jsonScript.type = 'application/json';
    document.head.append(jsonScript);
  }
  jsonScript.textContent = JSON.stringify(data);
}

async function load() {
  const data = await bulletinApi.getPublicAnnouncement();
  exposeData(data);
  window.__PUBLIC_NOTICE_LOADED_AT__ = new Date().toISOString();

  document.title = data.title || '综合公告（对外发布）';
  titleEl.textContent = data.title || '综合公告';
  metaEl.textContent =
    `发布时间 ${clockTime(data.updatedAt)} · 正文块 ${data.blocks.length} 个` +
    (data.filteredOut ? ` · 已按复用许可过滤 ${data.filteredOut} 段` : '');

  renderPublicAnnouncement(article, data);
  return data;
}

load().catch((err) => {
  article.replaceChildren();
  const p = document.createElement('p');
  p.className = 'empty-state';
  p.setAttribute('role', 'alert');
  p.textContent = `公告数据加载失败：${err.message}`;
  article.append(p);
  window.__PUBLIC_NOTICE_ERROR__ = String(err?.message || err);
});

// 支持浏览器往返缓存 / 手动刷新后重新取数（pageshow 时若有 bfcache 则重载）
window.addEventListener('pageshow', (event) => {
  if (event.persisted) load().catch(() => {});
});
