/**
 * 现场简报编辑台（原编辑台）控制器。
 * 管理多份本机简报（源稿 A/B…）：标题、段落正文、编辑备注的保存，
 * 以及每份源稿的独立公告地址。段落复用许可不在本页修改（在 announce.html），
 * 但这里实时显示许可状态，且内容保存不会覆盖许可。
 */
import { bulletinApi } from './bulletin-api.js';
import { normalizeParagraphInput, renderBulletin } from './bulletin.js';
import { clockTime, setStatus, toast } from './ui.js';

const listEl = document.querySelector('#briefing-list');
const editorHeading = document.querySelector('#editor-heading');
const titleInput = document.querySelector('#brief-title');
const notesInput = document.querySelector('#editor-notes');
const paragraphEditor = document.querySelector('#paragraph-editor');
const previewArticle = document.querySelector('#published');
const statusEl = document.querySelector('#desk-status');
const saveBtn = document.querySelector('#save-briefing');

let state = null;
let currentId = null;
/** 编辑器内的段落草稿：{ id, value(原始输入), format } */
let draftParagraphs = [];
let dirty = false;

function markDirty() {
  dirty = true;
  setStatus(statusEl, '有未保存的修改');
  renderPreview();
}

function renderList() {
  listEl.replaceChildren();
  for (const briefing of state.briefings) {
    const card = document.createElement('article');
    card.className = 'briefing-card' + (briefing.id === currentId ? ' active' : '');
    card.dataset.testid = `briefing-card-${briefing.id}`;
    card.dataset.briefingId = briefing.id;

    const head = document.createElement('div');
    head.className = 'briefing-card-head';
    const badge = document.createElement('span');
    badge.className = `source-badge badge-${briefing.id === 'A' ? 'a' : briefing.id === 'B' ? 'b' : 'generic'}`;
    badge.dataset.sourceMarker = briefing.id;
    badge.textContent = briefing.sourceLabel;
    const h3 = document.createElement('h3');
    h3.textContent = briefing.title;
    head.append(badge, h3);

    const reusable = briefing.paragraphs.filter((p) => p.reuseAllowed).length;
    const meta = document.createElement('div');
    meta.className = 'briefing-meta';
    meta.dataset.testid = `briefing-meta-${briefing.id}`;
    meta.textContent = `共 ${briefing.paragraphs.length} 段 · 已获准复用 ${reusable} 段 · 更新于 ${clockTime(briefing.updatedAt)}`;

    const actions = document.createElement('div');
    actions.className = 'briefing-card-actions';

    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'btn btn-primary';
    selectBtn.dataset.testid = `select-briefing-${briefing.id}`;
    selectBtn.textContent = briefing.id === currentId ? '正在编辑' : `编辑${briefing.sourceLabel}`;
    selectBtn.addEventListener('click', () => selectBriefing(briefing.id));

    const addr = document.createElement('a');
    addr.className = 'btn';
    addr.href = `./brief.html?id=${encodeURIComponent(briefing.id)}`;
    addr.target = '_blank';
    addr.rel = 'noopener';
    addr.dataset.testid = `brief-link-${briefing.id}`;
    addr.textContent = '打开独立公告地址';

    actions.append(selectBtn, addr);
    card.append(head, meta, actions);
    listEl.append(card);
  }
}

function renderEditor() {
  const briefing = state.briefings.find((b) => b.id === currentId);
  if (!briefing) {
    editorHeading.textContent = '编辑源稿';
    titleInput.value = '';
    notesInput.value = '';
    paragraphEditor.replaceChildren();
    renderBulletin(previewArticle, '');
    return;
  }

  editorHeading.textContent = `编辑${briefing.sourceLabel}：${briefing.title}`;
  titleInput.value = briefing.title;
  notesInput.value = briefing.notes || '';
  draftParagraphs = briefing.paragraphs.map((p) => ({ id: p.id, value: p.html, format: p.format }));
  renderParagraphRows();
  dirty = false;
  setStatus(statusEl, `已加载 ${briefing.sourceLabel} 的原版内容`);
  renderPreview();
}

function renderParagraphRows() {
  paragraphEditor.replaceChildren();
  draftParagraphs.forEach((para, index) => {
    const briefing = state.briefings.find((b) => b.id === currentId);
    const stored = briefing?.paragraphs.find((p) => p.id === para.id);

    const row = document.createElement('div');
    row.className = 'para-row';
    row.dataset.paragraphId = para.id;
    row.dataset.source = currentId;
    row.dataset.sourceId = currentId;
    row.dataset.testid = `desk-paragraph-${para.id}`;

    const head = document.createElement('div');
    head.className = 'para-row-head';

    const idTag = document.createElement('span');
    idTag.className = 'para-id';
    idTag.textContent = `段落 #${index + 1} · ${para.id}`;

    const perm = document.createElement('span');
    const allowed = stored?.reuseAllowed === true;
    perm.className = `perm-pill ${allowed ? 'on' : 'off'}`;
    perm.dataset.testid = `desk-perm-status-${currentId}-${para.id}`;
    perm.textContent = allowed ? '段落复用许可：已获准' : '段落复用许可：已撤回';

    const manageLink = document.createElement('a');
    manageLink.href = `./announce.html#perm-${currentId}-${para.id}`;
    manageLink.textContent = '在新版编辑台管理许可';
    manageLink.dataset.testid = `manage-perm-link-${currentId}-${para.id}`;

    const permToggle = document.createElement('button');
    permToggle.type = 'button';
    permToggle.className = allowed ? 'btn btn-danger' : 'btn btn-primary';
    permToggle.dataset.testid = `desk-perm-toggle-${currentId}-${para.id}`;
    permToggle.dataset.sourceId = currentId;
    permToggle.dataset.paragraphId = para.id;
    permToggle.textContent = allowed ? '撤回复用许可' : '授予复用许可';
    permToggle.setAttribute(
      'aria-label',
      `${allowed ? '撤回' : '授予'}${briefing.sourceLabel}段落 ${para.id} 的复用许可`,
    );
    permToggle.addEventListener('click', () => toggleDeskPermission(currentId, para.id, !allowed));

    head.append(idTag, perm, manageLink, permToggle);

    const textarea = document.createElement('textarea');
    textarea.dataset.testid = `desk-paragraph-input-${para.id}`;
    textarea.value = para.value;
    textarea.setAttribute('aria-label', `${currentId} 稿段落 ${index + 1} 正文（获准格式 HTML）`);
    textarea.addEventListener('input', () => {
      para.value = textarea.value;
      markDirty();
    });

    const tools = document.createElement('div');
    tools.className = 'para-tools';

    const formatLabel = document.createElement('label');
    formatLabel.className = 'hint';
    formatLabel.style.margin = '0';
    formatLabel.textContent = '获准格式：';
    const formatSelect = document.createElement('select');
    formatSelect.dataset.testid = `desk-format-${para.id}`;
    for (const [value, label] of [['p', '正文段落 <p>'], ['strong', '加粗引导 <strong>'], ['em', '强调 <em>']]) {
      const opt = document.createElement('option');
      opt.value = value;
      opt.textContent = label;
      if (para.format === value) opt.selected = true;
      formatSelect.append(opt);
    }
    formatSelect.addEventListener('change', () => {
      para.format = formatSelect.value;
      markDirty();
    });
    formatLabel.append(formatSelect);

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-danger';
    removeBtn.dataset.testid = `desk-remove-paragraph-${para.id}`;
    removeBtn.textContent = '删除段落';
    removeBtn.addEventListener('click', () => {
      draftParagraphs = draftParagraphs.filter((p) => p.id !== para.id);
      renderParagraphRows();
      markDirty();
    });

    tools.append(formatLabel, removeBtn);
    row.append(head, textarea, tools);
    paragraphEditor.append(row);
  });
}

function collectDoc() {
  const paragraphs = draftParagraphs.map((para) => {
    const normalized = normalizeParagraphInput(para.value);
    return {
      id: para.id,
      html: normalized.html,
      text: normalized.text,
      format: para.format,
    };
  });
  return { title: titleInput.value.trim() || `现场简报 ${currentId}`, notes: notesInput.value, paragraphs };
}

function renderPreview() {
  const doc = collectDoc();
  renderBulletin(previewArticle, doc.paragraphs.map((p) => p.html).join(''));
}

async function selectBriefing(id) {
  if (dirty && !window.confirm('当前源稿有未保存的修改，切换将丢失这些修改。确定切换吗？')) return;
  currentId = id;
  renderList();
  renderEditor();
}

async function toggleDeskPermission(sourceId, paragraphId, allowed) {
  const briefing = state.briefings.find((b) => b.id === sourceId);
  setStatus(statusEl, `正在${allowed ? '授予' : '撤回'} ${briefing?.sourceLabel ?? sourceId} 段落复用许可…`);
  try {
    const result = await bulletinApi.setPermission(sourceId, paragraphId, allowed);
    const target = state.briefings
      .find((b) => b.id === sourceId)
      ?.paragraphs.find((p) => p.id === paragraphId);
    if (target) {
      target.reuseAllowed = result.permission.allowed;
      target.grantedAt = result.permission.grantedAt ?? null;
    }
    renderList();
    renderParagraphRows();
    renderPreview();
    const msg = `${allowed ? '已授予' : '已撤回'} ${briefing?.sourceLabel ?? sourceId} 该段复用许可；综合公告公开内容已同步过滤`;
    setStatus(statusEl, msg);
    toast(msg);
  } catch (err) {
    renderParagraphRows();
    setStatus(statusEl, `许可操作失败：${err.message}`, true);
    toast(`许可操作失败：${err.message}`, true);
  }
}

async function saveCurrent() {
  if (!currentId) {
    toast('请先选择或新建一份本机简报', true);
    return;
  }
  const doc = collectDoc();
  saveBtn.disabled = true;
  setStatus(statusEl, '正在保存…');
  try {
    const result = await bulletinApi.saveBriefing(currentId, doc);
    // 以服务端返回为准（许可状态由服务端保留）
    const idx = state.briefings.findIndex((b) => b.id === currentId);
    if (idx >= 0) state.briefings[idx] = result.briefing;
    dirty = false;
    renderList();
    renderParagraphRows();
    renderPreview();
    setStatus(statusEl, `已保存 ${result.briefing.sourceLabel} · ${clockTime(result.briefing.updatedAt)}`);
    toast(`${result.briefing.sourceLabel} 已保存，原版内容可独立办理`);
  } catch (err) {
    setStatus(statusEl, `保存失败：${err.message}`, true);
    toast(`保存失败：${err.message}`, true);
  } finally {
    saveBtn.disabled = false;
  }
}

document.querySelector('#new-briefing').addEventListener('click', async () => {
  const nextId = String.fromCharCode(65 + state.briefings.length); // A, B, C…
  const id = state.briefings.some((b) => b.id === nextId) ? `B${Date.now().toString(36).slice(-3)}` : nextId;
  const briefing = {
    id,
    title: `现场简报 ${id}`,
    sourceLabel: `源稿 ${id}`,
    notes: '',
    updatedAt: new Date().toISOString(),
    paragraphs: [
      {
        id: 'p-1',
        html: '<p>在这里填写第一段正文。</p>',
        text: '在这里填写第一段正文。',
        format: 'p',
        reuseAllowed: false,
        grantedAt: null,
      },
    ],
  };
  state.briefings.push(briefing);
  currentId = id;
  renderList();
  renderEditor();
  // 立即落盘一份空稿，保证独立地址可访问
  await saveCurrent();
});

document.querySelector('#add-paragraph').addEventListener('click', () => {
  const id = `p-${Date.now().toString(36)}`;
  draftParagraphs.push({ id, value: '<p>新段落正文</p>', format: 'p' });
  renderParagraphRows();
  markDirty();
  const first = paragraphEditor.querySelector(`[data-testid="desk-paragraph-input-${id}"]`);
  first?.focus();
});

titleInput.addEventListener('input', markDirty);
notesInput.addEventListener('input', markDirty);
saveBtn.addEventListener('click', saveCurrent);

// 暴露给自动化检查 / 调试
window.__DESK__ = { getState: () => state, getCurrentId: () => currentId };

(async function init() {
  try {
    state = await bulletinApi.getState();
    currentId = state.briefings[0]?.id ?? null;
    renderList();
    renderEditor();
  } catch (err) {
    setStatus(statusEl, `数据加载失败：${err.message}`, true);
  }
})();
