// DOM 도우미. 브라우저 전용 모듈.
import { adaptCss, syncMediaRules } from './viewport.js';

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

export function clear(node) {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function injectCss(id, cssText) {
  let style = document.getElementById(id);
  if (!style) {
    style = document.createElement('style');
    style.id = id;
    document.head.appendChild(style);
  }
  const css = adaptCss(cssText);
  if (style.textContent !== css) {
    style.textContent = css;
    syncMediaRules();
  }
}

export function fmt(n) {
  const v = Math.round(Number(n) || 0);
  const s = String(Math.abs(v)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return v < 0 ? '-' + s : s;
}

export function fmtTime(sec) {
  const t = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(t / 60);
  const s = t % 60;
  return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
}

const CSS = `
.fp-layer{position:absolute;inset:0;pointer-events:auto;display:flex;flex-direction:column;justify-content:flex-end;background:rgba(0,0,0,.55);z-index:50}
.fp-layer.fp-center{justify-content:center;align-items:center}
.fp-sheet{box-sizing:border-box;width:100%;max-height:70%;overflow-y:auto;background:#1b1d24;color:#eee;border-radius:16px 16px 0 0;padding:16px 16px calc(16px + env(safe-area-inset-bottom));font:15px/1.4 system-ui,sans-serif}
.fp-dialog{box-sizing:border-box;width:min(86vw,340px);background:#1b1d24;color:#eee;border-radius:14px;padding:18px;font:15px/1.5 system-ui,sans-serif}
.fp-dialog p{margin:0 0 16px;white-space:pre-line}
.fp-row{display:flex;gap:10px;justify-content:flex-end}
.fp-btn{min-width:48px;min-height:48px;padding:0 18px;border:0;border-radius:10px;background:#3a3f4d;color:#fff;font:inherit;cursor:pointer}
.fp-btn.fp-ok{background:#c9822b}
.fp-sheet{overscroll-behavior:contain}
@media (orientation:landscape) and (max-height:560px){
.fp-layer:not(.fp-center){flex-direction:row;justify-content:flex-end;align-items:stretch}
.fp-sheet{width:min(64vw,520px);max-height:none;height:100%;border-radius:16px 0 0 16px;padding:12px calc(14px + env(safe-area-inset-right)) calc(12px + env(safe-area-inset-bottom)) 14px}
.fp-dialog{padding:14px 18px}
.fp-dialog p{margin-bottom:10px}
}
`;

function layerParent() {
  return document.getElementById('sheet') || document.body;
}

export function confirmDialog(message, okLabel, cancelLabel) {
  injectCss('fp-dom-css', CSS);
  return new Promise((resolve) => {
    const layer = el('div', 'fp-layer fp-center');
    const box = el('div', 'fp-dialog');
    box.setAttribute('role', 'dialog');
    box.appendChild(el('p', '', message));
    const row = el('div', 'fp-row');
    const cancel = el('button', 'fp-btn', cancelLabel || '취소');
    const ok = el('button', 'fp-btn fp-ok', okLabel || '확인');
    row.appendChild(cancel);
    row.appendChild(ok);
    box.appendChild(row);
    layer.appendChild(box);
    let done = false;
    const finish = (value) => {
      if (done) return;
      done = true;
      window.removeEventListener('keydown', onKey, true);
      if (layer.parentNode) layer.parentNode.removeChild(layer);
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(false); }
    };
    ok.addEventListener('click', () => finish(true));
    cancel.addEventListener('click', () => finish(false));
    window.addEventListener('keydown', onKey, true);
    layerParent().appendChild(layer);
    ok.focus();
  });
}

export function openSheet(contentEl, opts) {
  injectCss('fp-dom-css', CSS);
  const onClose = opts && opts.onClose;
  const layer = el('div', 'fp-layer');
  const sheet = el('div', 'fp-sheet');
  sheet.appendChild(contentEl);
  layer.appendChild(sheet);
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    if (layer.parentNode) layer.parentNode.removeChild(layer);
    if (onClose) onClose();
  };
  layer.addEventListener('click', (e) => {
    if (e.target === layer) close();
  });
  layerParent().appendChild(layer);
  return { close };
}
