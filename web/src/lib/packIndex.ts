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

const corpusIndexCache = new Map<string, CorpusIndexSummary>();
const corpusIndexInflight = new Map<string, Promise<CorpusIndexSummary>>();
const corpusWorksBySlug = new Map<string, Record<string, CorpusWork>>();
const corpusLoadedChunksBySlug = new Map<string, Set<string>>();
const corpusChunkInflight = new Map<string, Promise<boolean>>();

const anthologyIndexCache = new Map<string, StaticAnthologyIndex>();
const anthologyIndexInflight = new Map<string, Promise<StaticAnthologyIndex>>();
const anthologyBodyCache = new Map<string, string>();

function normalizeDataBase(pack: KnowledgePack): string {
  const raw = (pack.dataBase || `/lib/${pack.slug}/data`).replace(/\/+$/, '');
  return raw.startsWith('/') ? raw : '/' + raw;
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
  const supplementLabel = pack.corpusConfig?.supplementLabel || '补充史料';
  const supplementGroupName = pack.corpusConfig?.supplementGroupName || '补充篇目';

  const p = fetch(`${base}/index.json`, { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json() as Promise<RawCorpusIndexData>;
    })
    .then((idxData) => {
      const allItems: CorpusItem[] = [];
      const supplementItems: CorpusItem[] = [];
      const groupMeta: CorpusGroupMeta[] = [];
      const lmap = idxData.lessonMap || {};

      (idxData.curriculum || []).forEach((g) => {
        let total = 0;
        g.categories.forEach((cat) => {
          total += cat.items.length;
          cat.items.forEach((title, idx) => {
            const uid = `${g.id}_${cat.type}_${idx}`;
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
  const p = fetch(`${base}/${encodeURIComponent(chunkId)}.json`, { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json() as Promise<Record<string, CorpusWork>>;
    })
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
  const p = fetch(`${base}/index.json`, { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json() as Promise<StaticAnthologyIndex>;
    })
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
  const url = `${base}/${segs.map((s) => encodeURIComponent(s)).join('/')}`;
  const resp = await fetch(url, { credentials: 'same-origin' });
  if (!resp.ok) throw new Error('HTTP ' + resp.status);
  const text = await resp.text();
  anthologyBodyCache.set(cacheKey, text);
  return text;
}
