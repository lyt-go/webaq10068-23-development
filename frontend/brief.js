/**
 * 源稿独立公告地址页（brief.html?id=A / ?source=A / ?briefing=A）。
 * 无论该段的综合公告复用许可是否被撤回，这里始终返回并渲染源稿完整原版内容。
 */
import { bulletinApi } from './bulletin-api.js';
import { renderSourceBrief } from './bulletin.js';
import { clockTime } from './ui.js';

const badge = document.querySelector('#source-badge');
const titleEl = document.querySelector('#brief-title');
const metaEl = document.querySelector('#brief-meta');
const article = document.querySelector('#source-brief');
const errorEl = document.querySelector('#brief-error');

function resolveId() {
  const params = new URLSearchParams(window.location.search);
  const id = params.get('id') || params.get('source') || params.get('briefing') || '';
  if (id) return id;
  // 兼容 /brief/A 这类路径形式（静态托管时）
  const parts = window.location.pathname.split('/').filter(Boolean);
  const last = parts[parts.length - 1] || '';
  return last.replace(/\.html?$/i, '');
}

function showError(message) {
  errorEl.hidden = false;
  errorEl.textContent = message;
  titleEl.textContent = '未找到该源稿';
  article.replaceChildren();
}

(async function init() {
  const id = resolveId();
  window.__SOURCE_BRIEF_REQUEST_ID__ = id;
  try {
    const briefing = await bulletinApi.getBriefing(id);
    window.__SOURCE_BRIEF__ = briefing;
    document.title = `${briefing.sourceLabel} · ${briefing.title}`;

    badge.textContent = briefing.sourceLabel;
    badge.dataset.sourceMarker = briefing.id;
    badge.className = `source-badge ${briefing.id === 'A' ? 'badge-a' : briefing.id === 'B' ? 'badge-b' : 'badge-generic'}`;
    badge.dataset.testid = 'source-page-badge';

    titleEl.textContent = briefing.title;
    titleEl.dataset.sourceId = briefing.id;
    metaEl.textContent = `源稿独立公告地址 · 最后保存 ${clockTime(briefing.updatedAt)} · 共 ${briefing.paragraphs.length} 段原版正文`;

    renderSourceBrief(article, briefing);
  } catch (err) {
    // 没有指定 id 或 id 无效：列出可选源稿
    try {
      const state = await bulletinApi.getState();
      const links = state.briefings
        .map((b) => `<li><a href="./brief.html?id=${encodeURIComponent(b.id)}">${b.sourceLabel} — ${b.title}</a></li>`)
        .join('');
      article.innerHTML = `<p class="empty-state">请选择一份本机简报的独立公告地址：</p><ul>${links}</ul>`;
      titleEl.textContent = '源稿独立公告地址';
      metaEl.textContent = '';
    } catch {
      showError(`源稿加载失败：${err.message}`);
    }
  }
})();
