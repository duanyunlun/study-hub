import { auth, syncServerSession } from './firebase';
import type {
  CorpusGroupMeta,
  CorpusIndexSummary,
  CorpusItem,
  CorpusWork,
  KnowledgePack,
  LoadedCorpusEntry,
  StaticAnthologyIndex,
  StaticAnthologyItem
} from './types';

interface RawCorpusIndexData {
  meta?: Record<string, [string, ...string[]]>;
  lessonMap?: Record<string, string>;
  curriculum?: Array<{
    id: string;
    stage: string;
    grade: string;
    categories: Array<{ type: string; label: string; items: string[] }>;
  }>;
  coastal?: Array<{ workId: string; title: string }>;
}

const CORPUS_CACHE_NAME = 'study-hub-corpus-v2';
let oldCachesPruned = false;

const corpusIndexCache = new Map<string, CorpusIndexSummary>();
const corpusIndexInflight = new Map<string, Promise<CorpusIndexSummary>>();
const corpusWorksBySlug = new Map<string, Record<string, CorpusWork>>();
const corpusLoadedChunksBySlug = new Map<string, Set<string>>();
const corpusChunkInflight = new Map<string, Promise<boolean>>();
const corpusPreloadInflight = new Map<string, Promise<void>>();

const anthologyIndexCache = new Map<string, StaticAnthologyIndex>();
const anthologyIndexInflight = new Map<string, Promise<StaticAnthologyIndex>>();
const anthologyBodyCache = new Map<string, string>();

function normalizeDataBase(pack: KnowledgePack): string {
  const raw = (pack.dataBase || `/lib/${pack.slug}/data`).replace(/\/+$/, '');
  return raw.startsWith('/') ? raw : '/' + raw;
}

function packVersionQuery(pack: KnowledgePack): string {
  const tag = `${pack.updated || ''}|${pack.stats || ''}`.trim();
  return tag && tag !== '|' ? `?v=${encodeURIComponent(tag)}` : '';
}

async function openCorpusCache(): Promise<Cache | null> {
  if (typeof caches === 'undefined') return null;
  try {
    if (!oldCachesPruned) {
      oldCachesPruned = true;
      void caches.keys().then((keys) => {
        keys.forEach((k) => {
          if (k.startsWith('study-hub-corpus-') && k !== CORPUS_CACHE_NAME) {
            void caches.delete(k).catch(() => {});
          }
        });
      }).catch(() => {});
    }
    return await caches.open(CORPUS_CACHE_NAME);
  } catch {
    return null;
  }
}

async function fetchWithAuthRetry(url: string): Promise<Response> {
  let resp = await fetch(url, { credentials: 'same-origin' });
  if (resp.status === 401 && auth.currentUser) {
    const synced = await syncServerSession(auth.currentUser, true);
    if (synced) {
      resp = await fetch(url, { credentials: 'same-origin' });
    }
  }
  return resp;
}

async function fetchJsonCached<T>(url: string): Promise<T> {
  const cache = await openCorpusCache();
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit && hit.ok) {
        return (await hit.json()) as T;
      }
    } catch {
      // Fall through to network fetch
    }
  }

  const resp = await fetchWithAuthRetry(url);
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  if (cache) {
    void cache.put(url, resp.clone()).catch(() => {
      // Ignore quota or cache write errors
    });
  }
  return (await resp.json()) as T;
}

async function fetchTextCached(url: string): Promise<string> {
  const cache = await openCorpusCache();
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit && hit.ok) {
        return await hit.text();
      }
    } catch {
      // Fall through to network fetch
    }
  }

  const resp = await fetchWithAuthRetry(url);
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  if (cache) {
    void cache.put(url, resp.clone()).catch(() => {
      // Ignore quota or cache write errors
    });
  }
  return await resp.text();
}

export function getCachedCorpusIndex(slug: string): CorpusIndexSummary | null {
  return corpusIndexCache.get(slug) || null;
}

export function loadCorpusIndex(pack: KnowledgePack): Promise<CorpusIndexSummary> {
  const cached = corpusIndexCache.get(pack.slug);
  if (cached) return Promise.resolve(cached);

  const existing = corpusIndexInflight.get(pack.slug);
  if (existing) return existing;

  const base = normalizeDataBase(pack);
  const vq = packVersionQuery(pack);
  const supplementLabel = pack.corpusConfig?.supplementLabel || '补充史料';
  const supplementGroupName = pack.corpusConfig?.supplementGroupName || '补充篇目';

  const p = fetchJsonCached<RawCorpusIndexData>(`${base}/index.json${vq}`)
    .then((idxData) => {
      const allItems: CorpusItem[] = [];
      const supplementItems: CorpusItem[] = [];
      const groupMeta: CorpusGroupMeta[] = [];
      const lmap = idxData.lessonMap || {};

      (idxData.curriculum || []).forEach((g) => {
        let total = 0;
        const typeCounts = new Map<string, number>();
        const typeSeen = new Map<string, number>();
        g.categories.forEach((cat) => {
          typeCounts.set(cat.type, (typeCounts.get(cat.type) ?? 0) + 1);
        });
        g.categories.forEach((cat) => {
          const occ = typeSeen.get(cat.type) ?? 0;
          typeSeen.set(cat.type, occ + 1);
          total += cat.items.length;
          cat.items.forEach((title, idx) => {
            const uid = typeCounts.get(cat.type) === 1
              ? `${g.id}_${cat.type}_${idx}`
              : `${g.id}_${cat.type}_${occ}_${idx}`;
            allItems.push({
              uid,
              workId: lmap[uid] || '',
              groupId: g.id,
              stage: g.stage,
              groupName: g.grade,
              catType: cat.type,
              catLabel: cat.label,
              idxInCat: idx + 1,
              title
            });
          });
        });
        groupMeta.push({ id: g.id, stage: g.stage, name: g.grade, count: total });
      });

      (idxData.coastal || []).forEach((item, idx) => {
        supplementItems.push({
          uid: `COASTAL_${idx}`,
          workId: item.workId,
          groupId: 'COASTAL',
          stage: supplementLabel,
          groupName: supplementGroupName,
          catType: supplementLabel,
          catLabel: supplementLabel,
          idxInCat: idx + 1,
          title: item.title
        });
      });

      const summary: CorpusIndexSummary = {
        allItems,
        supplementItems,
        groupMeta,
        workMeta: idxData.meta || {}
      };
      corpusIndexCache.set(pack.slug, summary);
      corpusIndexInflight.delete(pack.slug);
      return summary;
    })
    .catch((err) => {
      corpusIndexInflight.delete(pack.slug);
      throw err;
    });

  corpusIndexInflight.set(pack.slug, p);
  return p;
}

export function isCorpusChunkLoaded(slug: string, chunkId: string): boolean {
  return Boolean(corpusLoadedChunksBySlug.get(slug)?.has(chunkId));
}

export function getCachedCorpusWork(slug: string, workId: string): CorpusWork | undefined {
  return corpusWorksBySlug.get(slug)?.[workId];
}

export function fetchCorpusChunk(pack: KnowledgePack, chunkId: string): Promise<boolean> {
  if (!chunkId || chunkId === 'ALL') return Promise.resolve(true);
  let loadedSet = corpusLoadedChunksBySlug.get(pack.slug);
  if (!loadedSet) {
    loadedSet = new Set<string>();
    corpusLoadedChunksBySlug.set(pack.slug, loadedSet);
  }
  if (loadedSet.has(chunkId)) return Promise.resolve(true);

  const key = `${pack.slug}::${chunkId}`;
  const existing = corpusChunkInflight.get(key);
  if (existing) return existing;

  const base = normalizeDataBase(pack);
  const vq = packVersionQuery(pack);
  const p = fetchJsonCached<Record<string, CorpusWork>>(
    `${base}/${encodeURIComponent(chunkId)}.json${vq}`
  )
    .then((obj) => {
      let works = corpusWorksBySlug.get(pack.slug);
      if (!works) {
        works = Object.create(null) as Record<string, CorpusWork>;
        corpusWorksBySlug.set(pack.slug, works);
      }
      Object.keys(obj).forEach((wid) => {
        works![wid] = obj[wid];
      });
      loadedSet!.add(chunkId);
      corpusChunkInflight.delete(key);
      return true;
    })
    .catch(() => {
      corpusChunkInflight.delete(key);
      return false;
    });

  corpusChunkInflight.set(key, p);
  return p;
}

export function preloadAllCorpusChunks(
  pack: KnowledgePack,
  summary: CorpusIndexSummary,
  onChunkLoaded?: () => void
): Promise<void> {
  const existing = corpusPreloadInflight.get(pack.slug);
  if (existing) return existing;

  const ids = summary.groupMeta.map((g) => g.id);
  if (summary.supplementItems.length > 0) ids.push('coastal');
  const pending = ids.filter((id) => !isCorpusChunkLoaded(pack.slug, id));
  if (pending.length === 0) return Promise.resolve();

  let cursor = 0;
  const concurrency = Math.min(4, pending.length);

  const worker = async () => {
    while (cursor < pending.length) {
      const cid = pending[cursor++];
      const ok = await fetchCorpusChunk(pack, cid);
      if (ok && onChunkLoaded) onChunkLoaded();
    }
  };

  const p = Promise.all(Array.from({ length: concurrency }, () => worker()))
    .then(() => {
      corpusPreloadInflight.delete(pack.slug);
    })
    .catch(() => {
      corpusPreloadInflight.delete(pack.slug);
    });

  corpusPreloadInflight.set(pack.slug, p);
  return p;
}

export function getLoadedCorpusEntries(packs: KnowledgePack[]): LoadedCorpusEntry[] {
  const out: LoadedCorpusEntry[] = [];
  const seen = new Set<string>();

  packs.forEach((pack) => {
    if (pack.engine !== 'corpus') return;
    const summary = corpusIndexCache.get(pack.slug);
    if (!summary) return;
    const works = corpusWorksBySlug.get(pack.slug);
    const fallbackAuthor = pack.corpusConfig?.authorFallback || '佚名';

    const pushItem = (item: CorpusItem) => {
      const docKey = `${pack.slug}/${item.workId}`;
      if (!item.workId || seen.has(docKey)) return;
      seen.add(docKey);
      const author = works?.[item.workId]?.a || summary.workMeta[item.workId]?.[0] || fallbackAuthor;
      out.push({
        packSlug: pack.slug,
        packTitle: pack.title,
        docKey,
        uid: item.uid,
        workId: item.workId,
        title: item.title,
        author,
        groupName: item.groupName,
        url: `/kb/${encodeURIComponent(pack.slug)}?uid=${encodeURIComponent(item.uid)}`
      });
    };

    summary.allItems.forEach(pushItem);
    summary.supplementItems.forEach(pushItem);
  });

  return out;
}

export function loadStaticAnthologyIndex(pack: KnowledgePack): Promise<StaticAnthologyIndex> {
  const cached = anthologyIndexCache.get(pack.slug);
  if (cached) return Promise.resolve(cached);

  const existing = anthologyIndexInflight.get(pack.slug);
  if (existing) return existing;

  const base = normalizeDataBase(pack);
  const vq = packVersionQuery(pack);
  const p = fetchJsonCached<StaticAnthologyIndex>(`${base}/index.json${vq}`)
    .then((data) => {
      const normalized: StaticAnthologyIndex = {
        title: data.title,
        items: Array.isArray(data.items) ? data.items : []
      };
      anthologyIndexCache.set(pack.slug, normalized);
      anthologyIndexInflight.delete(pack.slug);
      return normalized;
    })
    .catch((err) => {
      anthologyIndexInflight.delete(pack.slug);
      throw err;
    });

  anthologyIndexInflight.set(pack.slug, p);
  return p;
}

export async function loadStaticAnthologyItemBody(
  pack: KnowledgePack,
  item: StaticAnthologyItem
): Promise<string> {
  if (typeof item.body === 'string' && item.body.length > 0) return item.body;
  if (!item.file) return '';
  const cacheKey = `${pack.slug}::${item.id}`;
  const cached = anthologyBodyCache.get(cacheKey);
  if (cached !== undefined) return cached;

  const cleanRel = item.file.replace(/^\.\//, '').replace(/^\/+/, '');
  const segs = cleanRel.split('/');
  if (!cleanRel || cleanRel.includes('\\') || segs.some((s) => !s || s === '.' || s === '..')) {
    return '';
  }

  const base = normalizeDataBase(pack);
  const vq = packVersionQuery(pack);
  const url = `${base}/${segs.map((s) => encodeURIComponent(s)).join('/')}${vq}`;
  const text = await fetchTextCached(url);
  anthologyBodyCache.set(cacheKey, text);
  return text;
}
