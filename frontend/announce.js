/**
 * 综合公告编辑台（新版）控制器。
 *
 * 两个交叠操作的落点：
 *  1) 本页「段落复用许可」面板是许可的唯一写入口（POST /api/permissions），
 *     撤回后服务端公开载荷立即过滤该段；
 *  2) 本页也是「之前已经打开的综合公告」旧标签所使用的页面：旧标签持有打开时
 *     的公告文档，在其中填写并「保存新提醒」会整单 PUT 公告文档——文档里的源稿
 *     引用只是指针，公开内容仍由服务端按最新许可实时过滤，因此旧标签的滞后保存
 *     不会让已撤回的 A 段复活。
 */
import { bulletinApi } from './bulletin-api.js';
import { computePublicAnnouncement, makeId } from './shared/bulletin-model.ts';
import { renderPublicAnnouncement, sanitizeFragment } from './bulletin.js';
import { clockTime, setStatus, toast } from './ui.js';

const rowsEl = document.querySelector('#permission-rows');
const blockListEl = document.querySelector('#block-list');
const pickerEl = document.querySelector('#reusable-picker');
const titleInput = document.querySelector('#announcement-title');
const publishedInput = document.querySelector('#announcement-published');
const reminderInput = document.querySelector('#reminder-text');
const previewEl = document.querySelector('#announcement-preview');
const statusEl = document.querySelector('#announce-status');
const saveBtn = document.querySelector('#save-announcement');
const saveReminderBtn = document.querySelector('#save-reminder');

let state = null;
let doc = null;
let saving = false;

function shortText(text, max = 26) {
  const t = (text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

function findParagraph(sourceId, paragraphId) {
  const briefing = state.briefings.find((b) => b.id === sourceId);
  const paragraph = briefing?.paragraphs.find((p) => p.id === paragraphId);
  return { briefing, paragraph };
}

/* ---------------- 段落复用许可面板 ---------------- */

function renderPermissionRows() {
  rowsEl.replaceChildren();
  for (const briefing of state.briefings) {
    for (const paragraph of briefing.paragraphs) {
      const key = `${briefing.id}-${paragraph.id}`;
      const row = document.createElement('div');
      row.className = 'perm-row' + (paragraph.reuseAllowed ? '' : ' is-revoked');
      row.id = `perm-${key}`;
      row.dataset.testid = `perm-row-${key}`;
      row.dataset.source = briefing.id;
      row.dataset.sourceId = briefing.id;
      row.dataset.paragraphId = paragraph.id;
      row.dataset.reuseAllowed = String(paragraph.reuseAllowed);

      const info = document.createElement('div');
      info.className = 'perm-info';

      const line = document.createElement('div');
      line.className = 'perm-info-line';

      const badge = document.createElement('span');
      badge.className = `source-badge ${briefing.id === 'A' ? 'badge-a' : briefing.id === 'B' ? 'badge-b' : 'badge-generic'}`;
      badge.dataset.sourceMarker = briefing.id;
      badge.textContent = briefing.sourceLabel;

      const pid = document.createElement('span');
      pid.className = 'para-id';
      pid.textContent = `段落 ${paragraph.id}`;

      const statePill = document.createElement('span');
      statePill.className = `perm-state ${paragraph.reuseAllowed ? 'on' : 'off'}`;
      statePill.dataset.testid = `perm-state-${key}`;
      statePill.textContent = paragraph.reuseAllowed ? '已获准复用' : '复用许可已撤回';

      line.append(badge, pid, statePill);

      const text = document.createElement('p');
      text.className = 'perm-text';
      text.dataset.testid = `perm-text-${key}`;
      text.textContent = paragraph.text;

      info.append(line, text);

      const control = document.createElement('div');
      control.className = 'perm-control';

      const checkLabel = document.createElement('label');
      checkLabel.className = 'perm-check-label';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.className = 'reuse-checkbox';
      checkbox.checked = paragraph.reuseAllowed;
      checkbox.dataset.testid = `reuse-toggle-${key}`;
      checkbox.dataset.sourceId = briefing.id;
      checkbox.dataset.paragraphId = paragraph.id;
      checkbox.setAttribute(
        'aria-label',
        `${briefing.sourceLabel} 段落「${shortText(paragraph.text, 12)}」的段落复用许可，勾选表示获准`,
      );
      checkbox.addEventListener('change', () => applyPermission(briefing.id, paragraph.id, checkbox.checked));

      const checkText = document.createElement('span');
      checkText.textContent = '许可开关';
      checkLabel.append(checkbox, checkText);

      const revokeBtn = document.createElement('button');
      revokeBtn.type = 'button';
      revokeBtn.className = 'btn btn-danger';
      revokeBtn.dataset.testid = `perm-revoke-${key}`;
      revokeBtn.dataset.sourceId = briefing.id;
      revokeBtn.dataset.paragraphId = paragraph.id;
      revokeBtn.textContent = `撤回复用许可（${briefing.sourceLabel}）`;
      revokeBtn.setAttribute('aria-label', `撤回${briefing.sourceLabel}对该路况/正文段落的复用许可`);
      revokeBtn.hidden = !paragraph.reuseAllowed;
      revokeBtn.addEventListener('click', () => applyPermission(briefing.id, paragraph.id, false));

      const grantBtn = document.createElement('button');
      grantBtn.type = 'button';
      grantBtn.className = 'btn btn-primary';
      grantBtn.dataset.testid = `perm-grant-${key}`;
      grantBtn.dataset.sourceId = briefing.id;
      grantBtn.dataset.paragraphId = paragraph.id;
      grantBtn.textContent = `恢复复用许可（${briefing.sourceLabel}）`;
      grantBtn.setAttribute('aria-label', `恢复${briefing.sourceLabel}对该段落的复用许可`);
      grantBtn.hidden = paragraph.reuseAllowed;
      grantBtn.addEventListener('click', () => applyPermission(briefing.id, paragraph.id, true));

      control.append(checkLabel, revokeBtn, grantBtn);
      row.append(info, control);
      rowsEl.append(row);
    }
  }

  // 从原编辑台带 hash 跳转过来时高亮对应行
  const hash = window.location.hash.replace('#', '');
  if (hash && hash.startsWith('perm-')) {
    const target = document.getElementById(hash);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.style.transition = 'box-shadow .3s';
      target.style.boxShadow = '0 0 0 3px rgba(29,78,216,.35)';
      setTimeout(() => {
        target.style.boxShadow = '';
      }, 1800);
    }
  }
}

async function applyPermission(sourceId, paragraphId, allowed) {
  const key = `${sourceId}-${paragraphId}`;
  const { briefing, paragraph } = findParagraph(sourceId, paragraphId);
  if (!paragraph) {
    toast('未找到对应源稿段落', true);
    return;
  }
  setStatus(statusEl, `正在${allowed ? '授予' : '撤回'} ${briefing.sourceLabel} 段落复用许可…`);
  try {
    const result = await bulletinApi.setPermission(sourceId, paragraphId, allowed);
    // 以服务端状态为准更新本地
    paragraph.reuseAllowed = result.permission.allowed;
    paragraph.grantedAt = result.permission.grantedAt ?? null;
    briefing.updatedAt = new Date().toISOString();
    renderPermissionRows();
    renderPicker();
    renderBlocks();
    renderPreview();
    const action = allowed ? '已恢复' : '已撤回';
    const msg = `${action} ${briefing.sourceLabel}「${shortText(paragraph.text)}」的复用许可；对外公开数据已${allowed ? '重新包含' : '立即移除'}该段`;
    setStatus(statusEl, msg);
    toast(msg, !allowed ? false : false);
  } catch (err) {
    // 失败时还原控件
    renderPermissionRows();
    setStatus(statusEl, `许可操作失败：${err.message}`, true);
    toast(`许可操作失败：${err.message}`, true);
  }
}

/* ---------------- 选稿下拉（只列已获准段落） ---------------- */

function renderPicker() {
  const previous = pickerEl.value;
  pickerEl.replaceChildren();
  const placeholder = document.createElement('option');
  placeholder.value = '';
  placeholder.textContent = '请选择已获准复用的段落…';
  pickerEl.append(placeholder);

  for (const briefing of state.briefings) {
    for (const paragraph of briefing.paragraphs) {
      if (!paragraph.reuseAllowed) continue;
      const opt = document.createElement('option');
      opt.value = `${briefing.id}|${paragraph.id}`;
      opt.dataset.testid = `picker-option-${briefing.id}-${paragraph.id}`;
      opt.textContent = `${briefing.sourceLabel} · ${shortText(paragraph.text, 30)}`;
      pickerEl.append(opt);
    }
  }
  if (previous && [...pickerEl.options].some((o) => o.value === previous)) pickerEl.value = previous;
}

/* ---------------- 公告块列表 ---------------- */

function renderBlocks() {
  blockListEl.replaceChildren();
  if (doc.blocks.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'hint';
    empty.textContent = '公告还没有内容：从下方选择已获准段落，或添加自写提醒。';
    blockListEl.append(empty);
    return;
  }

  for (const block of doc.blocks) {
    if (block.kind === 'reminder') {
      const row = document.createElement('div');
      row.className = 'block-row reminder-row';
      row.dataset.testid = `block-row-${block.id}`;
      row.dataset.kind = 'reminder';
      row.dataset.reminderId = block.id;

      const head = document.createElement('div');
      head.className = 'block-row-head';
      const tag = document.createElement('span');
      tag.className = 'reminder-tag';
      tag.textContent = '自写提醒';
      const idTag = document.createElement('span');
      idTag.className = 'para-id';
      idTag.textContent = block.id;
      head.append(tag, idTag);

      const text = document.createElement('p');
      text.className = 'block-row-text';
      text.dataset.testid = `block-text-${block.id}`;
      text.textContent = block.text;

      const actions = document.createElement('div');
      actions.className = 'block-row-actions';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'btn btn-danger';
      remove.dataset.testid = `remove-block-${block.id}`;
      remove.textContent = '删除提醒';
      remove.addEventListener('click', () => {
        doc.blocks = doc.blocks.filter((b) => b.id !== block.id);
        renderBlocks();
        renderPreview();
      });
      actions.append(remove);

      row.append(head, text, actions);
      blockListEl.append(row);
      continue;
    }

    const { briefing, paragraph } = findParagraph(block.sourceId, block.paragraphId);
    const row = document.createElement('div');
    row.className = 'block-row source-row';
    row.dataset.testid = `block-row-${block.id}`;
    row.dataset.kind = 'source';
    row.dataset.blockId = block.id;
    row.dataset.source = block.sourceId;
    row.dataset.sourceId = block.sourceId;
    row.dataset.paragraphId = block.paragraphId;

    const head = document.createElement('div');
    head.className = 'block-row-head';

    const badge = document.createElement('span');
    badge.className = `source-badge ${block.sourceId === 'A' ? 'badge-a' : block.sourceId === 'B' ? 'badge-b' : 'badge-generic'}`;
    badge.dataset.sourceMarker = block.sourceId;
    badge.textContent = briefing ? briefing.sourceLabel : `源稿 ${block.sourceId}`;

    const refTag = document.createElement('span');
    refTag.className = 'para-id';
    refTag.textContent = `引用 ${block.sourceId}/${block.paragraphId}`;

    head.append(badge, refTag);

    if (!briefing || !paragraph) {
      const warn = document.createElement('span');
      warn.className = 'block-warn';
      warn.textContent = '源稿段落已不存在，公开数据将跳过该引用';
      head.append(warn);
    } else if (!paragraph.reuseAllowed) {
      const warn = document.createElement('span');
      warn.className = 'block-warn';
      warn.dataset.testid = `block-revoked-warn-${block.id}`;
      warn.textContent = '该段复用许可已撤回 · 对外页面与公开响应不再包含此段';
      head.append(warn);
    } else {
      const ok = document.createElement('span');
      ok.className = 'perm-pill on';
      ok.textContent = '复用许可有效';
      head.append(ok);
    }

    const body = document.createElement('div');
    body.className = 'block-row-text';
    body.dataset.testid = `block-text-${block.id}`;
    if (paragraph) body.append(sanitizeFragment(paragraph.html || paragraph.text));
    else body.textContent = '（找不到对应段落）';

    const actions = document.createElement('div');
    actions.className = 'block-row-actions';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-danger';
    remove.dataset.testid = `remove-block-${block.id}`;
    remove.textContent = '从公告移除引用';
    remove.addEventListener('click', () => {
      doc.blocks = doc.blocks.filter((b) => b.id !== block.id);
      renderBlocks();
      renderPicker();
      renderPreview();
    });
    actions.append(remove);

    row.append(head, body, actions);
    blockListEl.append(row);
  }
}

function renderPreview() {
  const projected = { briefings: state.briefings, announcement: doc };
  renderPublicAnnouncement(previewEl, computePublicAnnouncement(projected));
}

/* ---------------- 保存 ---------------- */

async function persistDoc() {
  if (saving) return null;
  saving = true;
  saveBtn.disabled = true;
  saveReminderBtn.disabled = true;
  try {
    const payload = {
      title: titleInput.value.trim() || doc.title,
      published: publishedInput.checked,
      blocks: doc.blocks,
    };
    const result = await bulletinApi.saveAnnouncement(payload);
    doc = JSON.parse(JSON.stringify(result.announcement));
    state.announcement = JSON.parse(JSON.stringify(result.announcement));
    titleInput.value = doc.title;
    publishedInput.checked = doc.published;
    renderBlocks();
    renderPreview();
    return result;
  } catch (err) {
    setStatus(statusEl, `公告保存失败：${err.message}`, true);
    toast(`公告保存失败：${err.message}`, true);
    return null;
  } finally {
    saving = false;
    saveBtn.disabled = false;
    saveReminderBtn.disabled = false;
  }
}

saveBtn.addEventListener('click', async () => {
  setStatus(statusEl, '正在保存公告…');
  const result = await persistDoc();
  if (result) {
    setStatus(statusEl, `公告已保存 · ${clockTime(result.announcement.updatedAt)}`);
    toast('综合公告已保存');
  }
});

saveReminderBtn.addEventListener('click', async () => {
  const text = reminderInput.value.trim();
  if (!text) {
    setStatus(statusEl, '请先填写自写提醒内容', true);
    reminderInput.focus();
    return;
  }
  // 旧标签交叠场景：把新提醒追加进本标签持有的公告文档后整单保存。
  // 服务端公开过滤只看当前许可，故文档中残留的 A 引用不会重新对外暴露。
  doc.blocks.push({ kind: 'reminder', id: makeId('rem'), text });
  renderBlocks();
  renderPreview();
  setStatus(statusEl, '正在保存新提醒…');
  const result = await persistDoc();
  if (result) {
    reminderInput.value = '';
    setStatus(statusEl, `新提醒已保存 · ${clockTime(result.announcement.updatedAt)}（共 ${result.announcement.blocks.length} 个块）`);
    toast('新提醒已保存，对外页面将展示');
  }
});

document.querySelector('#add-reused').addEventListener('click', () => {
  const value = pickerEl.value;
  if (!value) {
    setStatus(statusEl, '请先在下拉中选择一个已获准复用的段落', true);
    return;
  }
  const [sourceId, paragraphId] = value.split('|');
  const { paragraph } = findParagraph(sourceId, paragraphId);
  if (!paragraph || !paragraph.reuseAllowed) {
    setStatus(statusEl, '该段落尚未获准复用，不能选入', true);
    renderPicker();
    return;
  }
  doc.blocks.push({ kind: 'source', id: makeId('blk'), sourceId, paragraphId });
  renderBlocks();
  renderPreview();
  setStatus(statusEl, `已选入 ${sourceId} 稿段落；点击「保存公告」落盘`);
});

titleInput.addEventListener('input', () => {
  doc.title = titleInput.value;
  renderPreview();
});
publishedInput.addEventListener('change', () => {
  doc.published = publishedInput.checked;
  renderPreview();
});
reminderInput.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') saveReminderBtn.click();
});

// 调试 / 自动化钩子
window.__ANNOUNCE_DESK__ = {
  getState: () => state,
  getDoc: () => doc,
  getPublicPreview: () => computePublicAnnouncement({ briefings: state.briefings, announcement: doc }),
};

(async function init() {
  try {
    state = await bulletinApi.getState();
    doc = JSON.parse(JSON.stringify(state.announcement));
    titleInput.value = doc.title;
    publishedInput.checked = Boolean(doc.published);
    renderPermissionRows();
    renderPicker();
    renderBlocks();
    renderPreview();
    setStatus(statusEl, '综合公告已加载（本标签保留打开时的文档状态）');
  } catch (err) {
    setStatus(statusEl, `数据加载失败：${err.message}`, true);
    toast(`数据加载失败：${err.message}`, true);
  }
})();
