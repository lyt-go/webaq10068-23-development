/** 轻量 UI 辅助：状态行与浮动提示。 */

export function setStatus(node, message, isError = false) {
  if (!node) return
  node.textContent = message || ''
  node.classList.toggle('error', Boolean(isError))
}

let toastTimer = null
export function toast(message, isError = false) {
  let node = document.querySelector('.toast')
  if (!node) {
    node = document.createElement('div')
    node.className = 'toast'
    document.body.append(node)
  }
  node.textContent = message
  node.classList.toggle('error', Boolean(isError))
  node.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => node.remove(), 2600)
}

export function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

/** 时间戳格式化为 HH:MM:SS（本地时区）。 */
export function clockTime(iso) {
  const d = iso ? new Date(iso) : new Date()
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
