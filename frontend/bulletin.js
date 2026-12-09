const allowed = new Set(['P', 'EM', 'STRONG', 'BR']);

function copyContent(node) {
  if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.data);
  const result = allowed.has(node.nodeName)
    ? document.createElement(node.nodeName.toLowerCase())
    : document.createDocumentFragment();
  for (const child of node.childNodes) result.append(copyContent(child));
  return result;
}

/**
 * 把只含获准标签（P/EM/STRONG/BR）的 HTML 片段清洗为安全节点。
 * 非白名单标签会被剥掉标签、保留其子内容（与原 renderBulletin 行为一致）。
 */
export function sanitizeFragment(html) {
  const input = document.createElement('template');
  input.innerHTML = typeof html === 'string' ? html : '';
  const fragment = document.createDocumentFragment();
  for (const child of input.content.childNodes) fragment.append(copyContent(child));
  return fragment;
}

export function renderBulletin(article, text) {
  const input = document.createElement('template');
  input.innerHTML = text;
  article.replaceChildren(copyContent(input.content));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/**
 * 渲染综合公告对外公开载荷（computePublicAnnouncement 的结果）。
 * 每个仍可复用的源稿段落都带可机检的来源标记；自写提醒带「自写提醒」标记。
 */
export function renderPublicAnnouncement(article, data) {
  article.replaceChildren();
  article.dataset.announcement = 'public';

  if (!data || data.published === false) {
    article.append(el('p', 'empty-state', '该综合公告尚未对外发布。'));
    return;
  }

  const blocks = Array.isArray(data.blocks) ? data.blocks : [];
  if (blocks.length === 0) {
    article.append(el('p', 'empty-state', '当前没有仍可展示的公告内容：复用段落许可均已撤回，且暂无自写提醒。'));
    return;
  }

  for (const block of blocks) {
    if (block.kind === 'source') {
      const section = el('section', 'notice-block reused-block');
      section.dataset.kind = 'reused';
      section.dataset.source = block.sourceId;
      section.dataset.sourceId = block.sourceId;
      section.dataset.sourceMarker = block.sourceId;
      section.dataset.paragraphId = block.paragraphId;
      section.dataset.blockId = block.blockId;
      section.dataset.reuseActive = 'true';

      const body = el('div', 'block-body');
      body.append(sanitizeFragment(block.html || block.text));
      section.append(body);

      const marker = el('footer', 'source-marker');
      marker.dataset.source = block.sourceId;
      marker.dataset.sourceMarker = block.sourceId;
      const tag = el('span', 'source-marker-tag', block.marker || `来源：${block.sourceLabel}`);
      tag.dataset.source = block.sourceId;
      tag.dataset.sourceMarker = block.sourceId;
      marker.append(tag);
      marker.append(el('span', 'source-marker-note', '（本机简报正文 · 按获准格式复用）'));
      section.append(marker);

      article.append(section);
    } else {
      const section = el('section', 'notice-block reminder-block');
      section.dataset.kind = 'reminder';
      section.dataset.reminderId = block.id;

      const tag = el('span', 'reminder-tag', '自写提醒');
      section.append(tag);
      const body = el('div', 'block-body reminder-body');
      body.textContent = block.text || '';
      section.append(body);

      article.append(section);
    }
  }
}

/** 渲染源稿（A/B）自己的独立公告地址：完整原版内容，不受复用撤回影响。 */
export function renderSourceBrief(article, briefing) {
  article.replaceChildren();
  article.dataset.sourceBrief = briefing.id;

  for (const paragraph of briefing.paragraphs || []) {
    const section = el('section', 'brief-paragraph');
    section.dataset.source = briefing.id;
    section.dataset.sourceId = briefing.id;
    section.dataset.paragraphId = paragraph.id;
    const body = el('div', 'block-body');
    body.append(sanitizeFragment(paragraph.html || paragraph.text));
    section.append(body);
    const byline = el('footer', 'source-marker source-marker-inline');
    byline.dataset.source = briefing.id;
    const tag = el('span', 'source-marker-tag', `来源：${briefing.sourceLabel}`);
    tag.dataset.source = briefing.id;
    tag.dataset.sourceMarker = briefing.id;
    byline.append(tag);
    section.append(byline);
    article.append(section);
  }
}

/** 把编辑在段落框里输入的内容归一化为安全 HTML + 纯文本。 */
export function normalizeParagraphInput(value) {
  const raw = typeof value === 'string' ? value : '';
  const looksLikeHtml = /<\s*[a-zA-Z/!]/.test(raw);
  const htmlSource = looksLikeHtml ? raw : `<p>${raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`;
  const fragment = sanitizeFragment(htmlSource);
  const holder = document.createElement('div');
  holder.append(fragment);
  return {
    html: holder.innerHTML,
    text: (holder.textContent || '').replace(/\s+/g, ' ').trim(),
  };
}
