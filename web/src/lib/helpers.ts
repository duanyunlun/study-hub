import type {
  CatalogItem,
  KnowledgeCollection,
  KnowledgePack,
  NoteStatus,
  PackEngine
} from './types';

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

function randomTokenId(prefix: 'd_' | 'c_'): string {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_';
  const buf = new Uint8Array(14);
  crypto.getRandomValues(buf);
  let out = prefix;
  for (let i = 0; i < buf.length; i++) {
    out += chars[buf[i] % chars.length];
  }
  return out;
}

export function generateDocId(): string {
  return randomTokenId('d_');
}

export function generateCollectionId(): string {
  return randomTokenId('c_');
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

export function clampOrder(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return Math.max(0, Math.min(100000, Math.round(fallback)));
  return Math.max(0, Math.min(100000, Math.round(n)));
}

export function resolveInternalRoute(rawUrl: string): { path: string; external: boolean } | null {
  const u = String(rawUrl || '').trim();
  if (!u) return null;
  if (/^https?:\/\//i.test(u)) {
    return { path: u, external: true };
  }
  const normalized = u.replace(/^\.\//, '/');
  if (normalized.startsWith('/lib/gd-yuwen')) {
    const qIdx = normalized.indexOf('?');
    return { path: '/kb/gd-yuwen' + (qIdx >= 0 ? normalized.slice(qIdx) : ''), external: false };
  }
  if (normalized.startsWith('/yuwen')) {
    const qIdx = normalized.indexOf('?');
    return { path: '/kb/gd-yuwen' + (qIdx >= 0 ? normalized.slice(qIdx) : ''), external: false };
  }
  if (normalized.startsWith('/viewers/md')) {
    const qIdx = normalized.indexOf('?');
    return { path: '/read' + (qIdx >= 0 ? normalized.slice(qIdx) : ''), external: false };
  }
  if (
    normalized.startsWith('/kb') ||
    normalized.startsWith('/read') ||
    normalized.startsWith('/docs') ||
    normalized.startsWith('/notes') ||
    normalized === '/'
  ) {
    return { path: normalized, external: false };
  }
  return { path: normalized, external: false };
}

export interface ParsedFrontmatterDoc {
  title: string;
  author: string;
  group: string;
  category: string;
  source: string;
  summary: string;
  tags: string[];
  order: number;
  content: string;
}

function unquoteYaml(val: string): string {
  const v = val.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    try {
      if (v.startsWith('"')) return String(JSON.parse(v));
    } catch {
      // Fallback below
    }
    return v.slice(1, -1);
  }
  return v;
}

export function parseFrontmatterMarkdown(
  rawText: string,
  fallbackTitle: string,
  defaults?: { author?: string; group?: string; category?: string; order?: number }
): ParsedFrontmatterDoc {
  const text = String(rawText || '').replace(/\r\n/g, '\n');
  let body = text;
  const meta: Record<string, string> = {};
  let tags: string[] = [];

  const fmMatch = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (fmMatch) {
    const fmBlock = fmMatch[1];
    body = fmMatch[2].replace(/^\n+/, '');
    let inTagList = false;
    const listTags: string[] = [];

    for (const line of fmBlock.split('\n')) {
      if (inTagList) {
        const li = line.match(/^\s*-\s+(.+)$/);
        if (li) {
          listTags.push(unquoteYaml(li[1]));
          continue;
        }
        inTagList = false;
      }
      const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
      if (!kv) continue;
      const key = kv[1].toLowerCase();
      const val = kv[2].trim();
      if (key === 'tags') {
        if (!val) {
          inTagList = true;
          continue;
        }
        if (val.startsWith('[') && val.endsWith(']')) {
          try {
            const parsed = JSON.parse(val) as unknown;
            if (Array.isArray(parsed)) {
              tags = parseTags(parsed.map(String));
              continue;
            }
          } catch {
            // Fall back to comma split
          }
          tags = parseTags(val.slice(1, -1));
        } else {
          tags = parseTags(unquoteYaml(val));
        }
      } else {
        meta[key] = unquoteYaml(val);
      }
    }
    if (listTags.length > 0 && tags.length === 0) {
      tags = parseTags(listTags);
    }
  }

  const h1Match = body.match(/^#\s+(.+?)\s*$/m);
  const title = (meta.title || (h1Match ? h1Match[1].trim() : fallbackTitle) || '未命名文章').slice(0, 200);
  const author = (meta.author || defaults?.author || '').slice(0, 160);
  const group = (meta.group || meta.chapter || meta.section || defaults?.group || '').slice(0, 100);
  const category = (meta.category || defaults?.category || '').slice(0, 60);
  const source = (meta.source || meta.date || meta.from || '').slice(0, 200);
  const summary = (meta.summary || meta.description || '').slice(0, 400);
  const order = clampOrder(meta.order, defaults?.order ?? 0);

  return {
    title,
    author,
    group,
    category,
    source,
    summary,
    tags,
    order,
    content: body.slice(0, 150000)
  };
}

export function resolveCatalogEngine(item: CatalogItem): PackEngine {
  if (item.engine) return item.engine;
  if (item.type === 'markdown') return 'markdown';
  if (item.type === 'external') return 'external';
  if (item.slug === 'gd-yuwen') return 'corpus';
  return 'embed';
}

export function buildPackFromCatalog(item: CatalogItem, pinnedSlugs: string[]): KnowledgePack {
  const engine = resolveCatalogEngine(item);
  const isPinned = pinnedSlugs.includes(item.slug) || (pinnedSlugs.length === 0 && Boolean(item.pinned));
  return {
    id: item.slug,
    slug: item.slug,
    title: item.title,
    category: item.category,
    summary: item.summary,
    tags: Array.isArray(item.tags) ? item.tags : [],
    source: 'static',
    engine,
    url: engine === 'external' ? item.url : `/kb/${encodeURIComponent(item.slug)}`,
    entryPath: item.entryPath,
    dataBase: item.dataBase,
    corpusConfig: item.corpus,
    pinned: isPinned,
    status: 'active',
    order: typeof item.order === 'number' ? item.order : 999,
    updated: item.updated || '',
    stats: item.stats || ''
  };
}

export function buildPackFromCollection(
  col: KnowledgeCollection,
  articleCount: number,
  authorCount: number
): KnowledgePack {
  const statsParts: string[] = [`${articleCount} 篇`];
  if (authorCount > 1) statsParts.push(`${authorCount} 位作者`);
  else if (authorCount === 1 && col.defaultAuthor) statsParts.push(col.defaultAuthor);

  return {
    id: col.id,
    slug: col.id,
    title: col.title,
    category: col.category,
    summary: col.summary,
    tags: col.tags,
    source: 'cloud',
    engine: 'anthology',
    url: `/kb/${col.id}`,
    defaultAuthor: col.defaultAuthor,
    pinned: col.pinned,
    status: col.status,
    order: 50,
    updated: col.updatedAtDisplay,
    stats: statsParts.join(' · '),
    articleCount,
    authorCount
  };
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
