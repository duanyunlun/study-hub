import type { NoteStatus } from './types';

export function cleanDocKey(rawKey: string): string {
  const clean = String(rawKey || '')
    .trim()
    .replace(/^\/+/, '')
    .replace(/\.md$/i, '')
    .replace(/[\r\n]/g, '');
  if (!clean || clean.includes('..') || clean.includes('\\')) {
    throw new Error('非法的笔记键: ' + rawKey);
  }
  return clean.slice(0, 300);
}

export function docKeyToNoteId(docKey: string): string {
  const clean = cleanDocKey(docKey);
  const bytes = new TextEncoder().encode(clean);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const b64url = btoa(bin)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  const id = 'n_' + b64url;
  if (id.length < 4 || id.length > 1400) {
    throw new Error('笔记键长度超出允许范围');
  }
  return id;
}

export function generateDocId(): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
  const buf = new Uint8Array(14);
  crypto.getRandomValues(buf);
  let out = 'd_';
  for (let i = 0; i < buf.length; i++) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

export function parseTags(raw: string | string[]): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((t) => String(t).trim())
    : String(raw || '').split(/[,，、\s]+/).map((t) => t.replace(/^#/, '').trim());
  const out: string[] = [];
  const seen = new Set<string>();
  let totalLen = 0;
  for (const part of parts) {
    const tag = part.slice(0, 40).trim();
    if (!tag || seen.has(tag)) continue;
    const nextLen = totalLen + (out.length ? 1 : 0) + tag.length;
    if (out.length >= 20 || nextLen > 820) break;
    seen.add(tag);
    out.push(tag);
    totalLen = nextLen;
  }
  return out;
}

export function normalizeNoteStatus(raw: string): NoteStatus {
  const s = String(raw || '').trim();
  if (s === '已读' || s === '重点收藏') return s;
  return '';
}

export function nowDisplay(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return (
    d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
    ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes())
  );
}

export function makeExcerpt(body: string, maxLen = 110): string {
  const flat = String(body || '')
    .replace(/\s+/g, ' ')
    .replace(/[#>*_`]/g, '')
    .trim();
  const cut = flat.length > maxLen ? flat.slice(0, maxLen) + '…' : flat;
  return cut.slice(0, 300);
}

export function sanitizeNoteUrl(rawUrl: string): string {
  const u = String(rawUrl || '').trim().slice(0, 1000);
  if (!u) return '';
  if (/^https?:\/\//i.test(u)) {
    return u.replace(/^(https?):\/\//i, (_, scheme: string) => scheme.toLowerCase() + '://');
  }
  if (/^(\.\/|\.\.\/|\/[^/])/.test(u)) return u;
  return '';
}

export function countWords(text: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  const cjk = (clean.match(/[\u4e00-\u9fa5]/g) || []).length;
  const latin = (clean.replace(/[\u4e00-\u9fa5]/g, ' ').match(/[A-Za-z0-9_]+/g) || []).length;
  return Math.min(200000, cjk + latin);
}

export function resolveInternalRoute(rawUrl: string): { path: string; external: boolean } | null {
  const u = String(rawUrl || '').trim();
  if (!u) return null;
  if (/^https?:\/\//i.test(u)) {
    return { path: u, external: true };
  }
  const normalized = u.replace(/^\.\//, '/');
  if (normalized.startsWith('/lib/gd-yuwen/index.html')) {
    const qIdx = normalized.indexOf('?');
    return { path: '/yuwen' + (qIdx >= 0 ? normalized.slice(qIdx) : ''), external: false };
  }
  if (normalized.startsWith('/lib/gd-yuwen')) {
    const qIdx = normalized.indexOf('?');
    return { path: '/yuwen' + (qIdx >= 0 ? normalized.slice(qIdx) : ''), external: false };
  }
  if (normalized.startsWith('/viewers/md/index.html') || normalized.startsWith('/viewers/md')) {
    const qIdx = normalized.indexOf('?');
    return { path: '/read' + (qIdx >= 0 ? normalized.slice(qIdx) : ''), external: false };
  }
  if (normalized.startsWith('/yuwen') || normalized.startsWith('/read') || normalized.startsWith('/docs') || normalized.startsWith('/notes') || normalized === '/') {
    return { path: normalized, external: false };
  }
  return { path: normalized, external: false };
}

export function downloadMarkdownFile(filename: string, content: string): void {
  const safeName = (filename || 'note').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
  const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName.endsWith('.md') ? safeName : safeName + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
