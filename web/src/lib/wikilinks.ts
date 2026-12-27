import { makeExcerpt } from './helpers';
import type {
  BacklinkHit,
  KnowledgeCollection,
  KnowledgeDoc,
  KnowledgePack,
  LoadedCorpusEntry,
  StudyNote,
  WikiLinkTarget
} from './types';

export interface ParsedWikiLink {
  raw: string;
  target: string;
  label: string;
}

export interface LinkRegistry {
  resolve: (target: string) => WikiLinkTarget | null;
  allTargets: WikiLinkTarget[];
}

export function normalizeLinkTitle(raw: string): string {
  return String(raw || '')
    .trim()
    .replace(/^[《「『"']+|[》」』"']+$/g, '')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function extractWikiLinks(text: string): ParsedWikiLink[] {
  const source = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`\n]+`/g, ' ');
  const out: ParsedWikiLink[] = [];
  const seen = new Set<string>();
  const re = /\[\[([^\]\n]+)\]\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(source)) !== null) {
    const inner = m[1].trim();
    if (!inner) continue;
    const pipeIdx = inner.indexOf('|');
    const target = (pipeIdx >= 0 ? inner.slice(0, pipeIdx) : inner).trim();
    const label = (pipeIdx >= 0 ? inner.slice(pipeIdx + 1) : target).trim();
    if (!target) continue;
    const key = `${target}|${label}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ raw: m[0], target, label: label || target });
  }
  return out;
}

export function buildLinkRegistry(
  packs: KnowledgePack[],
  docsList: KnowledgeDoc[],
  notesList: StudyNote[],
  corpusEntries: LoadedCorpusEntry[],
  collectionsMap: Record<string, KnowledgeCollection>
): LinkRegistry {
  const byDocKey = new Map<string, WikiLinkTarget>();
  const byTitle = new Map<string, WikiLinkTarget>();
  const allTargets: WikiLinkTarget[] = [];

  const register = (item: WikiLinkTarget, allowTitleOverwrite = false) => {
    allTargets.push(item);
    const dk = item.docKey.trim().toLowerCase();
    if (dk && !byDocKey.has(dk)) {
      byDocKey.set(dk, item);
    }
    const nt = normalizeLinkTitle(item.title);
    if (nt && (allowTitleOverwrite || !byTitle.has(nt))) {
      byTitle.set(nt, item);
    }
  };

  // Cloud docs and anthology articles take highest priority for title resolution
  docsList.forEach((d) => {
    const col = d.collectionId ? collectionsMap[d.collectionId] : undefined;
    const isArticle = Boolean(col);
    const url = col ? `/kb/${col.id}?item=${encodeURIComponent(d.id)}` : `/docs/${d.id}`;
    register({
      docKey: `kb/${d.id}`,
      title: d.title,
      label: d.title,
      kind: isArticle ? 'article' : 'doc',
      subtitle: col
        ? `${col.title}${d.author ? ' · ' + d.author : ''}`
        : `${d.category}${d.author ? ' · ' + d.author : ''}`,
      url
    }, true);
  });

  // Knowledge packs (static and cloud)
  packs.forEach((p) => {
    if (p.engine === 'external') return;
    register({
      docKey: p.source === 'cloud' ? `pack/${p.id}` : `md/${p.slug}`,
      title: p.title,
      label: p.title,
      kind: 'pack',
      subtitle: `${p.category} · ${p.stats || (p.source === 'cloud' ? '云端文集' : '知识包')}`,
      url: p.url
    });
  });

  // Loaded corpus lessons (e.g. gd-yuwen 1,663 items)
  corpusEntries.forEach((e) => {
    register({
      docKey: e.docKey,
      title: e.title,
      label: e.title,
      kind: 'corpus',
      subtitle: `${e.packTitle} · ${e.groupName} · ${e.author}`,
      url: e.url
    });
  });

  // Notes fallback (in case a note references a lesson not yet loaded)
  notesList.forEach((n) => {
    const key = n.docKey.trim().toLowerCase();
    if (byDocKey.has(key)) return;
    register({
      docKey: n.docKey,
      title: n.title,
      label: n.title,
      kind: 'note',
      subtitle: `感悟 · ${n.topicTitle || n.topic}${n.author ? ' · ' + n.author : ''}`,
      url: n.url && n.url.startsWith('/') ? n.url : '/notes'
    });
  });

  const resolve = (rawTarget: string): WikiLinkTarget | null => {
    const clean = String(rawTarget || '').trim();
    if (!clean) return null;
    const byKey = byDocKey.get(clean.toLowerCase());
    if (byKey) return byKey;
    const byT = byTitle.get(normalizeLinkTitle(clean));
    if (byT) return byT;
    return null;
  };

  return { resolve, allTargets };
}

export function computeBacklinks(
  currentDocKey: string,
  currentTitle: string,
  docsList: KnowledgeDoc[],
  notesList: StudyNote[],
  collectionsMap: Record<string, KnowledgeCollection>
): BacklinkHit[] {
  const targetKey = String(currentDocKey || '').trim().toLowerCase();
  const targetTitle = normalizeLinkTitle(currentTitle);
  if (!targetKey && !targetTitle) return [];

  const matchesTarget = (rawTarget: string): boolean => {
    const t = String(rawTarget || '').trim();
    if (!t) return false;
    if (targetKey && t.toLowerCase() === targetKey) return true;
    if (targetTitle && normalizeLinkTitle(t) === targetTitle) return true;
    return false;
  };

  const hits: BacklinkHit[] = [];
  const seenSources = new Set<string>();

  docsList.forEach((doc) => {
    const selfKey = `kb/${doc.id}`;
    if (targetKey && selfKey.toLowerCase() === targetKey) return;
    const links = extractWikiLinks(doc.content);
    if (!links.some((l) => matchesTarget(l.target))) return;
    if (seenSources.has(selfKey)) return;
    seenSources.add(selfKey);
    const col = doc.collectionId ? collectionsMap[doc.collectionId] : undefined;
    hits.push({
      sourceKind: col ? 'article' : 'doc',
      title: doc.title,
      subtitle: col
        ? `文集《${col.title}》${doc.author ? ' · ' + doc.author : ''}`
        : `单篇笔记 · ${doc.category}`,
      snippet: doc.summary || makeExcerpt(doc.content, 90),
      url: col ? `/kb/${col.id}?item=${encodeURIComponent(doc.id)}` : `/docs/${doc.id}`,
      docKey: selfKey
    });
  });

  notesList.forEach((note) => {
    if (targetKey && note.docKey.trim().toLowerCase() === targetKey) return;
    const links = extractWikiLinks(note.body);
    if (!links.some((l) => matchesTarget(l.target))) return;
    const sourceId = `note:${note.docKey}`;
    if (seenSources.has(sourceId)) return;
    seenSources.add(sourceId);
    hits.push({
      sourceKind: 'note',
      title: `感悟：${note.title}`,
      subtitle: `${note.topicTitle || note.topic}${note.updatedAtDisplay ? ' · ' + note.updatedAtDisplay : ''}`,
      snippet: note.excerpt || makeExcerpt(note.body, 90),
      url: '/notes',
      docKey: note.docKey
    });
  });

  return hits;
}
