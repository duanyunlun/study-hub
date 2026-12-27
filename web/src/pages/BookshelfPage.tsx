import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import { useKnowledge, type SaveDocInput } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import { parseFrontmatterMarkdown } from '../lib/helpers';
import type { KnowledgeDoc, KnowledgePack, PackEngine } from '../lib/types';

interface BookshelfPageProps {
  navigate: (to: string) => void;
}

type SourceFilter = 'ALL' | 'PACKS' | 'DOCS' | 'FAV' | 'ARCHIVED';

function packBadgeInfo(pack: KnowledgePack): { label: string; cls: string } {
  if (pack.source === 'cloud') return { label: '云端文集', cls: 'badge-cloud' };
  const map: Record<PackEngine, { label: string; cls: string }> = {
    corpus: { label: '精读语料', cls: 'badge-star' },
    anthology: { label: '静态文集', cls: 'badge-app' },
    markdown: { label: '内置指南', cls: 'badge-markdown' },
    embed: { label: '交互应用', cls: 'badge-app' },
    external: { label: '外部资料', cls: 'badge-external' }
  };
  return map[pack.engine] || { label: pack.engine, cls: 'badge-app' };
}

export function BookshelfPage({ navigate }: BookshelfPageProps) {
  const {
    docsList,
    docsMap,
    packs,
    packsMap,
    prefs,
    setNoteContext,
    setCreatePackModalOpen,
    batchCreateDocs,
    updateDocItem,
    updateCollection,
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

  const standaloneDocs = useMemo(
    () => docsList.filter((d) => !d.collectionId),
    [docsList]
  );

  const categories = useMemo(() => {
    const set = new Set<string>();
    packs.forEach((p) => {
      if (p.status !== 'archived' && p.category) set.add(p.category);
    });
    standaloneDocs.forEach((d) => {
      if (d.status !== 'archived' && d.category) set.add(d.category);
    });
    return Array.from(set);
  }, [packs, standaloneDocs]);

  const recentEntries = useMemo(() => {
    const items: Array<{ key: string; label: string; path: string }> = [];
    const seen = new Set<string>();

    prefs.recentKeys.forEach((rk) => {
      if (seen.has(rk)) return;
      if (rk.startsWith('pack:')) {
        const slug = rk.slice(5);
        const pack = packsMap[slug];
        if (pack && pack.engine !== 'external') {
          seen.add(rk);
          items.push({ key: rk, label: pack.title, path: pack.url });
        }
      } else if (rk.startsWith('doc:')) {
        const id = rk.slice(4);
        const doc = docsMap[id];
        if (doc) {
          seen.add(rk);
          const path = doc.collectionId
            ? `/kb/${doc.collectionId}?item=${encodeURIComponent(doc.id)}`
            : `/docs/${doc.id}`;
          items.push({ key: rk, label: doc.title, path });
        }
      } else if (rk.startsWith('cat:')) {
        const slug = rk.slice(4);
        const pack = packsMap[slug];
        if (pack && pack.engine !== 'external') {
          seen.add(rk);
          items.push({ key: rk, label: pack.title, path: pack.url });
        }
      } else if (rk.startsWith('yuwen:')) {
        const uid = rk.slice(6);
        seen.add(rk);
        items.push({ key: rk, label: '继续阅读语文课文', path: `/kb/gd-yuwen?uid=${encodeURIComponent(uid)}` });
      }
    });

    if (items.length === 0 && prefs.lastYuwenUid) {
      items.push({
        key: 'yuwen:' + prefs.lastYuwenUid,
        label: '继续阅读语文课文',
        path: `/kb/gd-yuwen?uid=${encodeURIComponent(prefs.lastYuwenUid)}`
      });
    }
    return items.slice(0, 6);
  }, [prefs.recentKeys, prefs.lastYuwenUid, packsMap, docsMap]);

  const kw = keyword.trim().toLowerCase();

  const filteredPacks = useMemo<KnowledgePack[]>(() => {
    if (sourceFilter === 'DOCS') return [];
    return packs.filter((p) => {
      if (sourceFilter === 'ARCHIVED') {
        if (p.status !== 'archived') return false;
      } else if (p.status === 'archived') {
        return false;
      }
      if (sourceFilter === 'FAV' && !p.pinned) return false;
      if (selectedCat !== 'ALL' && p.category !== selectedCat) return false;
      if (activeTag && !p.tags.includes(activeTag)) return false;
      if (kw) {
        const hay = [p.title, p.summary, p.category, p.defaultAuthor || '', p.tags.join(' ')]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [packs, sourceFilter, selectedCat, activeTag, kw]);

  const filteredDocs = useMemo<KnowledgeDoc[]>(() => {
    if (sourceFilter === 'PACKS') return [];
    return standaloneDocs.filter((d) => {
      if (sourceFilter === 'ARCHIVED') {
        if (d.status !== 'archived') return false;
      } else if (d.status === 'archived') {
        return false;
      }
      if (sourceFilter === 'FAV' && !d.pinned) return false;
      if (selectedCat !== 'ALL' && d.category !== selectedCat) return false;
      if (activeTag && !d.tags.includes(activeTag)) return false;
      if (kw) {
        const hay = [d.title, d.author, d.summary, d.category, d.tags.join(' '), d.content.slice(0, 800)]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [standaloneDocs, sourceFilter, selectedCat, activeTag, kw]);

  const totalShown = filteredPacks.length + filteredDocs.length;

  const handleImportMarkdown = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setImporting(true);
    try {
      const inputs: SaveDocInput[] = [];
      for (const file of Array.from(files)) {
        const text = await file.text();
        const baseName = file.name.replace(/\.(md|markdown|txt)$/i, '');
        const parsed = parseFrontmatterMarkdown(text, baseName, { category: '导入笔记' });
        inputs.push({
          collectionId: '',
          title: parsed.title,
          category: parsed.category || '导入笔记',
          author: parsed.author,
          group: parsed.group,
          source: parsed.source,
          summary: parsed.summary,
          tags: parsed.tags.length > 0 ? parsed.tags : ['Markdown'],
          order: parsed.order,
          content: parsed.content
        });
      }
      const created = await batchCreateDocs(inputs);
      if (created.length === 1) {
        recordRecentKey(`doc:${created[0].id}`);
        pushToast(`已导入《${created[0].title}》`, 'ok');
        navigate(`/docs/${created[0].id}`);
      } else {
        pushToast(`已导入 ${created.length} 篇独立笔记`, 'ok');
      }
    } catch (err) {
      pushToast('导入失败：' + formatUiError(err), 'err');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const openPack = (pack: KnowledgePack) => {
    recordRecentKey(`pack:${pack.slug}`);
    if (pack.engine === 'external') {
      window.open(pack.url, '_blank', 'noopener,noreferrer');
      return;
    }
    navigate(pack.url);
  };

  return (
    <main className="page-main">
      <div className="page-head">
        <div className="page-head-title">
          <h1>个人知识库</h1>
          <p>统一微内核管理精读语料、作者文集、交互专题与双向引用笔记</p>
        </div>
        <div className="page-head-actions">
          <input
            ref={fileInputRef}
            type="file"
            multiple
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
            className="hub-btn hub-btn-sm"
            onClick={() => navigate('/docs/new')}
          >
            + 新建单篇
          </button>
          <button
            type="button"
            className="hub-btn hub-btn-primary hub-btn-sm"
            id="btn-new-pack-shelf"
            onClick={() => setCreatePackModalOpen(true)}
          >
            + 新建知识库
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
          placeholder="筛选知识库合集、作者、笔记标题、正文片段或标签…"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>

      <div className="filter-bar">
        {([
          ['ALL', '全部'],
          ['PACKS', '知识库合集'],
          ['DOCS', '单篇笔记'],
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
                ? '目前没有已归档的知识库或笔记。'
                : sourceFilter === 'DOCS' && standaloneDocs.length === 0
                  ? '还没有独立单篇笔记，点击「+ 新建单篇」或「导入 .md」开始记录。'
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
            {filteredPacks.map((pack) => {
              const badge = packBadgeInfo(pack);
              return (
                <article key={`${pack.source}:${pack.id}`} className="card">
                  <div className="card-top">
                    <div className="badges">
                      <span className={`badge ${badge.cls}`}>{badge.label}</span>
                      <span className="badge badge-cat">{pack.category}</span>
                      {pack.status === 'archived' && <span className="badge badge-archived">已归档</span>}
                    </div>
                    <button
                      type="button"
                      className={`fav-btn${pack.pinned ? ' is-fav' : ''}`}
                      title={pack.pinned ? '取消收藏' : '置顶收藏'}
                      aria-label="收藏"
                      onClick={() => {
                        if (pack.source === 'cloud') {
                          void updateCollection(pack.id, { pinned: !pack.pinned });
                        } else {
                          void togglePinCatalogSlug(pack.slug);
                        }
                      }}
                    >
                      {pack.pinned ? '★' : '☆'}
                    </button>
                  </div>

                  <button
                    type="button"
                    className="card-title-btn"
                    onClick={() => openPack(pack)}
                  >
                    {pack.title}
                    {pack.engine === 'external' ? ' ↗' : ''}
                  </button>

                  <p className="card-summary">{pack.summary || '点击进入浏览或管理内容。'}</p>

                  <div className="card-foot">
                    <div className="tag-list">
                      {pack.tags.map((t) => (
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
                      {[pack.stats, pack.updated].filter(Boolean).join(' · ')}
                    </span>
                  </div>
                </article>
              );
            })}

            {filteredDocs.map((d) => (
              <article key={d.id} className="card">
                <div className="card-top">
                  <div className="badges">
                    <span className="badge badge-cloud">单篇笔记</span>
                    <span className="badge badge-cat">{d.category}</span>
                    {d.author && <span className="badge badge-star">{d.author}</span>}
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
          </>
        )}
      </section>

      <footer className="app-footer" style={{ marginTop: 36 }}>
        统一微内核 + 可插拔知识包 · 仅限本人私有访问
      </footer>
    </main>
  );
}
