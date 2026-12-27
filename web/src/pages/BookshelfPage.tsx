import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import { resolveInternalRoute } from '../lib/helpers';
import type { CatalogItem, KnowledgeDoc } from '../lib/types';

interface BookshelfPageProps {
  navigate: (to: string) => void;
}

type SourceFilter = 'ALL' | 'CLOUD' | 'CATALOG' | 'FAV' | 'ARCHIVED';

const TYPE_LABELS: Record<CatalogItem['type'], string> = {
  app: '专题应用',
  markdown: '内置笔记',
  external: '外部资料'
};

export function BookshelfPage({ navigate }: BookshelfPageProps) {
  const {
    docsList,
    docsMap,
    catalog,
    prefs,
    setNoteContext,
    createDoc,
    updateDocItem,
    togglePinCatalogSlug,
    recordRecentKey,
    pushToast
  } = useKnowledge();

  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('ALL');
  const [selectedCat, setSelectedCat] = useState('ALL');
  const [activeTag, setActiveTag] = useState('');
  const [keyword, setKeyword] = useState('');
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = '书架 · 个人知识库';
    setNoteContext({
      docKey: 'study-hub/home',
      title: '个人知识库书架',
      topic: 'study-hub',
      topicTitle: '资料库总览',
      url: '/'
    });
  }, [setNoteContext]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    docsList.forEach((d) => {
      if (d.status !== 'archived' && d.category) set.add(d.category);
    });
    catalog.forEach((c) => {
      if (c.category) set.add(c.category);
    });
    return Array.from(set);
  }, [docsList, catalog]);

  const recentEntries = useMemo(() => {
    const items: Array<{ key: string; label: string; path: string }> = [];
    const seen = new Set<string>();

    prefs.recentKeys.forEach((rk) => {
      if (seen.has(rk)) return;
      if (rk.startsWith('doc:')) {
        const id = rk.slice(4);
        const doc = docsMap[id];
        if (doc) {
          seen.add(rk);
          items.push({ key: rk, label: doc.title, path: `/docs/${doc.id}` });
        }
      } else if (rk.startsWith('cat:')) {
        const slug = rk.slice(4);
        const cat = catalog.find((c) => c.slug === slug);
        if (cat) {
          const target = resolveInternalRoute(cat.url);
          if (target && !target.external) {
            seen.add(rk);
            items.push({ key: rk, label: cat.title, path: target.path });
          }
        }
      } else if (rk.startsWith('yuwen:')) {
        const uid = rk.slice(6);
        seen.add(rk);
        items.push({ key: rk, label: '继续阅读语文课文', path: `/yuwen?uid=${encodeURIComponent(uid)}` });
      }
    });

    if (items.length === 0 && prefs.lastYuwenUid) {
      items.push({
        key: 'yuwen:' + prefs.lastYuwenUid,
        label: '继续阅读语文课文',
        path: `/yuwen?uid=${encodeURIComponent(prefs.lastYuwenUid)}`
      });
    }
    return items.slice(0, 6);
  }, [prefs.recentKeys, prefs.lastYuwenUid, docsMap, catalog]);

  const kw = keyword.trim().toLowerCase();

  const filteredDocs = useMemo<KnowledgeDoc[]>(() => {
    if (sourceFilter === 'CATALOG') return [];
    return docsList.filter((d) => {
      if (sourceFilter === 'ARCHIVED') {
        if (d.status !== 'archived') return false;
      } else if (d.status === 'archived') {
        return false;
      }
      if (sourceFilter === 'FAV' && !d.pinned) return false;
      if (selectedCat !== 'ALL' && d.category !== selectedCat) return false;
      if (activeTag && !d.tags.includes(activeTag)) return false;
      if (kw) {
        const hay = [d.title, d.summary, d.category, d.tags.join(' '), d.content.slice(0, 800)]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [docsList, sourceFilter, selectedCat, activeTag, kw]);

  const filteredCatalog = useMemo<CatalogItem[]>(() => {
    if (sourceFilter === 'CLOUD' || sourceFilter === 'ARCHIVED') return [];
    return catalog.filter((it) => {
      const isFav = prefs.pinnedSlugs.includes(it.slug);
      if (sourceFilter === 'FAV' && !isFav) return false;
      if (selectedCat !== 'ALL' && it.category !== selectedCat) return false;
      if (activeTag && !(it.tags || []).includes(activeTag)) return false;
      if (kw) {
        const hay = [it.title, it.summary, it.category, (it.tags || []).join(' ')]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [catalog, prefs.pinnedSlugs, sourceFilter, selectedCat, activeTag, kw]);

  const totalShown = filteredDocs.length + filteredCatalog.length;

  const handleImportMarkdown = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImporting(true);
    try {
      const text = await file.text();
      const normalized = text.replace(/\r\n/g, '\n');
      const h1Match = normalized.match(/^#\s+(.+?)\s*$/m);
      const baseName = file.name.replace(/\.(md|markdown|txt)$/i, '');
      const title = (h1Match ? h1Match[1].trim() : baseName).slice(0, 200);
      const created = await createDoc({
        title,
        category: '导入笔记',
        summary: '',
        tags: ['Markdown'],
        content: normalized
      });
      recordRecentKey(`doc:${created.id}`);
      pushToast(`已导入《${created.title}》`, 'ok');
      navigate(`/docs/${created.id}`);
    } catch (err) {
      pushToast('导入失败：' + formatUiError(err), 'err');
    } finally {
      setImporting(false);
    }
  };

  const openCatalogItem = (it: CatalogItem) => {
    recordRecentKey(`cat:${it.slug}`);
    const target = resolveInternalRoute(it.url);
    if (!target) return;
    if (target.external) window.open(target.path, '_blank', 'noopener,noreferrer');
    else navigate(target.path);
  };

  return (
    <main className="page-main">
      <div className="page-head">
        <div className="page-head-title">
          <h1>我的书架</h1>
          <p>统一管理在线 Markdown 笔记、内置专题资料与跨设备阅读进度</p>
        </div>
        <div className="page-head-actions">
          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt,text/markdown,text/plain"
            style={{ display: 'none' }}
            onChange={(e) => void handleImportMarkdown(e)}
          />
          <button
            type="button"
            className="hub-btn hub-btn-sm"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
          >
            {importing ? '导入中…' : '导入 .md'}
          </button>
          <button
            type="button"
            className="hub-btn hub-btn-primary hub-btn-sm"
            onClick={() => navigate('/docs/new')}
          >
            + 新建云端笔记
          </button>
        </div>
      </div>

      {recentEntries.length > 0 && (
        <section className="recent-strip" aria-label="最近阅读">
          <span className="recent-label">最近阅读</span>
          <div className="recent-links">
            {recentEntries.map((r) => (
              <button
                key={r.key}
                type="button"
                className="recent-link"
                onClick={() => navigate(r.path)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="search-strip">
        <input
          type="search"
          className="text-input search-box"
          placeholder="筛选书架标题、简介、正文片段或标签…"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>

      <div className="filter-bar">
        {([
          ['ALL', '全部'],
          ['CLOUD', '云端笔记'],
          ['CATALOG', '内置专题'],
          ['FAV', '仅看收藏'],
          ['ARCHIVED', '已归档']
        ] as Array<[SourceFilter, string]>).map(([val, label]) => (
          <button
            key={val}
            type="button"
            className={`pill${sourceFilter === val ? ' active' : ''}`}
            onClick={() => setSourceFilter(val)}
          >
            {label}
          </button>
        ))}

        {categories.length > 0 && <span className="pill-sep" />}

        {categories.length > 0 && (
          <button
            type="button"
            className={`pill${selectedCat === 'ALL' ? ' active' : ''}`}
            onClick={() => setSelectedCat('ALL')}
          >
            全部分类
          </button>
        )}

        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            className={`pill${selectedCat === cat ? ' active' : ''}`}
            onClick={() => setSelectedCat(cat)}
          >
            {cat}
          </button>
        ))}

        <span className="count-note">共 {totalShown} 项</span>
      </div>

      {activeTag && (
        <div className="active-tag-bar">
          <span>当前标签筛选：</span>
          <strong>#{activeTag}</strong>
          <button type="button" className="pill" onClick={() => setActiveTag('')}>
            清除标签
          </button>
        </div>
      )}

      <section className="grid" aria-live="polite">
        {totalShown === 0 ? (
          <div className="empty-box">
            <p>
              {sourceFilter === 'ARCHIVED'
                ? '目前没有已归档的笔记。'
                : sourceFilter === 'CLOUD' && docsList.length === 0
                  ? '还没有云端笔记，点击右上角「新建云端笔记」或「导入 .md」开始记录。'
                  : '没有找到符合当前筛选条件的资料。'}
            </p>
            {(activeTag || keyword || selectedCat !== 'ALL') && (
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                onClick={() => {
                  setActiveTag('');
                  setKeyword('');
                  setSelectedCat('ALL');
                }}
              >
                清空筛选
              </button>
            )}
          </div>
        ) : (
          <>
            {filteredDocs.map((d) => (
              <article key={d.id} className="card">
                <div className="card-top">
                  <div className="badges">
                    <span className="badge badge-cloud">云端笔记</span>
                    <span className="badge badge-cat">{d.category}</span>
                    {d.status === 'archived' && <span className="badge badge-archived">已归档</span>}
                  </div>
                  <button
                    type="button"
                    className={`fav-btn${d.pinned ? ' is-fav' : ''}`}
                    title={d.pinned ? '取消置顶' : '置顶收藏'}
                    aria-label="收藏"
                    onClick={() => void updateDocItem(d.id, { pinned: !d.pinned })}
                  >
                    {d.pinned ? '★' : '☆'}
                  </button>
                </div>

                <button
                  type="button"
                  className="card-title-btn"
                  onClick={() => {
                    recordRecentKey(`doc:${d.id}`);
                    navigate(`/docs/${d.id}`);
                  }}
                >
                  {d.title}
                </button>

                <p className="card-summary">{d.summary || '点击进入阅读或编辑。'}</p>

                <div className="card-foot">
                  <div className="tag-list">
                    {d.tags.map((t) => (
                      <button
                        key={t}
                        type="button"
                        className="tag-btn"
                        onClick={() => setActiveTag((cur) => (cur === t ? '' : t))}
                      >
                        #{t}
                      </button>
                    ))}
                  </div>
                  <span className="card-meta">
                    {d.wordCount} 字 · {d.updatedAtDisplay}
                  </span>
                </div>
              </article>
            ))}

            {filteredCatalog.map((it) => {
              const isFav = prefs.pinnedSlugs.includes(it.slug);
              const badgeCls =
                it.type === 'app'
                  ? 'badge-app'
                  : it.type === 'markdown'
                    ? 'badge-markdown'
                    : 'badge-external';
              return (
                <article key={it.slug} className="card">
                  <div className="card-top">
                    <div className="badges">
                      <span className="badge badge-cat">{it.category}</span>
                      <span className={`badge ${badgeCls}`}>{TYPE_LABELS[it.type] || it.type}</span>
                    </div>
                    <button
                      type="button"
                      className={`fav-btn${isFav ? ' is-fav' : ''}`}
                      title={isFav ? '取消收藏' : '收藏置顶'}
                      aria-label="收藏"
                      onClick={() => void togglePinCatalogSlug(it.slug)}
                    >
                      {isFav ? '★' : '☆'}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="card-title-btn"
                    onClick={() => openCatalogItem(it)}
                  >
                    {it.title}
                    {it.type === 'external' ? ' ↗' : ''}
                  </button>

                  <p className="card-summary">{it.summary || '点击打开阅读。'}</p>

                  <div className="card-foot">
                    <div className="tag-list">
                      {(it.tags || []).map((t) => (
                        <button
                          key={t}
                          type="button"
                          className="tag-btn"
                          onClick={() => setActiveTag((cur) => (cur === t ? '' : t))}
                        >
                          #{t}
                        </button>
                      ))}
                    </div>
                    <span className="card-meta">
                      {[it.stats, it.updated].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                </article>
              );
            })}
          </>
        )}
      </section>

      <footer className="app-footer" style={{ marginTop: 36 }}>
        仅供个人学习与资料整理 · 私有空间访问受限
      </footer>
    </main>
  );
}
