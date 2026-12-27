import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BacklinksPanel } from '../components/BacklinksPanel';
import { useKnowledge } from '../context/KnowledgeContext';
import {
  fetchCorpusChunk,
  getCachedCorpusIndex,
  getCachedCorpusWork,
  isCorpusChunkLoaded,
  loadCorpusIndex
} from '../lib/packIndex';
import type { CorpusIndexSummary, CorpusItem, KnowledgePack } from '../lib/types';

interface CorpusReaderPageProps {
  pack: KnowledgePack;
  search: string;
  navigate: (to: string) => void;
}

function chunkIdForGroup(groupId: string): string {
  return groupId === 'COASTAL' ? 'coastal' : groupId;
}

function catTagClass(catType: string): string {
  if (catType === '识字与蒙学韵文') return 'badge-read';
  if (catType === '古诗词曲与古典戏曲') return 'badge-star';
  if (catType === '文言文') return 'badge-app';
  if (catType === '补充史料') return 'badge-external';
  return 'badge-cat';
}

function shouldCenterPoetry(item: CorpusItem, text: string, centerCats: string[]): boolean {
  if (!centerCats.includes(item.catType)) return false;
  if (!text || text.length > 260) return false;
  if (
    item.title.includes('（并序）') ||
    item.title.includes('戏') ||
    item.title.includes('窦娥冤') ||
    item.title.includes('游园')
  ) {
    return false;
  }
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  return lines.reduce((m, s) => Math.max(m, s.length), 0) <= 34;
}

export function CorpusReaderPage({ pack, search, navigate }: CorpusReaderPageProps) {
  const {
    notesMap,
    prefs,
    drawerOpen,
    accountModalOpen,
    commandOpen,
    createPackModalOpen,
    setDrawerOpen,
    setNoteContext,
    recordRecentKey,
    saveYuwenProgress,
    notifyCorpusIndexLoaded
  } = useKnowledge();

  const cfg = pack.corpusConfig || {};
  const allGroupsLabel = cfg.allGroupsLabel || '全部章节';
  const unitLabel = cfg.unitLabel || '篇';
  const supplementLabel = cfg.supplementLabel || '补充史料';
  const supplementGroupName = cfg.supplementGroupName || '补充篇目';
  const searchPlaceholder = cfg.searchPlaceholder || '搜索篇名、作者、正文或译文…';
  const authorFallback = cfg.authorFallback || '佚名';
  const categories = useMemo(
    () =>
      cfg.categories && cfg.categories.length > 0
        ? cfg.categories
        : ([['ALL', '全部体裁']] as Array<[string, string]>),
    [cfg.categories]
  );
  const classicalCats = useMemo(() => cfg.classicalCategories || [], [cfg.classicalCategories]);
  const centerPoetryCats = useMemo(() => cfg.centerPoetryCategories || [], [cfg.centerPoetryCategories]);
  const sections = cfg.sections || {};

  const [indexData, setIndexData] = useState<CorpusIndexSummary | null>(() =>
    getCachedCorpusIndex(pack.slug)
  );
  const [loadError, setLoadError] = useState('');
  const [chunkVersion, setChunkVersion] = useState(0);
  const [currentGroup, setCurrentGroup] = useState('');
  const [currentCat, setCurrentCat] = useState('ALL');
  const [keyword, setKeyword] = useState('');
  const [selectedUid, setSelectedUid] = useState('');
  const preloadStartedRef = useRef(false);
  const paneOriginalRef = useRef<HTMLElement>(null);
  const paneNotesRef = useRef<HTMLElement>(null);

  const urlUid = useMemo(() => new URLSearchParams(search).get('uid') || '', [search]);

  // Load pack index via shared cache
  useEffect(() => {
    document.title = `${pack.title} · 个人知识库`;
    const cached = getCachedCorpusIndex(pack.slug);
    if (cached) {
      setIndexData(cached);
      setLoadError('');
      if (!currentGroup && cached.groupMeta[0]) {
        setCurrentGroup(cached.groupMeta[0].id);
      }
      return;
    }
    let alive = true;
    setLoadError('');
    setIndexData(null);
    loadCorpusIndex(pack)
      .then((summary) => {
        if (!alive) return;
        setIndexData(summary);
        notifyCorpusIndexLoaded();
        if (summary.groupMeta[0]) {
          setCurrentGroup(summary.groupMeta[0].id);
        }
      })
      .catch(() => {
        if (alive) setLoadError(`加载《${pack.title}》索引失败，请刷新重试。`);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pack.slug, pack.title, notifyCorpusIndexLoaded]);

  // Resolve initial UID from query string or cloud-synced progress (for gd-yuwen)
  useEffect(() => {
    if (!indexData) return;
    const isYuwen = pack.slug === 'gd-yuwen';
    const targetUid = urlUid || (isYuwen ? prefs.lastYuwenUid : '');
    if (targetUid) {
      const hit =
        indexData.allItems.find((l) => l.uid === targetUid) ||
        indexData.supplementItems.find((l) => l.uid === targetUid);
      if (hit) {
        setCurrentGroup(hit.groupId);
        setSelectedUid(hit.uid);
        void fetchCorpusChunk(pack, chunkIdForGroup(hit.groupId)).then(() =>
          setChunkVersion((v) => v + 1)
        );
        return;
      }
    }
    const firstGroupId = indexData.groupMeta[0]?.id;
    if (firstGroupId) {
      setCurrentGroup((cur) => cur || firstGroupId);
      void fetchCorpusChunk(pack, firstGroupId).then(() => setChunkVersion((v) => v + 1));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexData, pack.slug, urlUid]);

  const preloadAll = useCallback(() => {
    if (!indexData || preloadStartedRef.current) return;
    const ids = indexData.groupMeta.map((g) => g.id);
    if (indexData.supplementItems.length > 0) ids.push('coastal');
    const pending = ids.filter((id) => !isCorpusChunkLoaded(pack.slug, id));
    if (pending.length === 0) return;
    preloadStartedRef.current = true;
    let idx = 0;
    const worker = async () => {
      while (idx < pending.length) {
        const cid = pending[idx++];
        await fetchCorpusChunk(pack, cid);
      }
    };
    Promise.all([worker(), worker(), worker()]).then(() => {
      preloadStartedRef.current = false;
      setChunkVersion((v) => v + 1);
      notifyCorpusIndexLoaded();
    });
  }, [indexData, pack, notifyCorpusIndexLoaded]);

  const getAuthor = useCallback(
    (item: CorpusItem): string => {
      const w = getCachedCorpusWork(pack.slug, item.workId);
      if (w && w.a) return w.a;
      const m = indexData?.workMeta[item.workId];
      return (m && m[0]) || authorFallback;
    },
    [pack.slug, indexData, authorFallback]
  );

  const filteredItems = useMemo(() => {
    if (!indexData) return [];
    const kw = keyword.trim().toLowerCase();
    const pool =
      currentGroup === 'COASTAL'
        ? indexData.supplementItems
        : currentGroup === 'ALL'
          ? indexData.allItems
          : indexData.allItems.filter((l) => l.groupId === currentGroup);

    return pool.filter((l) => {
      if (currentGroup !== 'COASTAL' && currentCat !== 'ALL' && l.catType !== currentCat) return false;
      if (kw) {
        const w = getCachedCorpusWork(pack.slug, l.workId);
        const hitTitle = l.title.toLowerCase().includes(kw);
        const hitAuthor = getAuthor(l).toLowerCase().includes(kw);
        const hitText = Boolean(w?.t && w.t.toLowerCase().includes(kw));
        const hitTr = Boolean(w?.tr && w.tr.toLowerCase().includes(kw));
        if (!hitTitle && !hitAuthor && !hitText && !hitTr) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexData, pack.slug, currentGroup, currentCat, keyword, chunkVersion, getAuthor]);

  const activeIdx = filteredItems.findIndex((l) => l.uid === selectedUid);
  const currentItem = activeIdx >= 0 ? filteredItems[activeIdx] : filteredItems[0] || null;
  const effectiveIdx = activeIdx >= 0 ? activeIdx : currentItem ? 0 : -1;

  const prevItem = effectiveIdx > 0 ? filteredItems[effectiveIdx - 1] : null;
  const nextItem =
    effectiveIdx >= 0 && effectiveIdx < filteredItems.length - 1
      ? filteredItems[effectiveIdx + 1]
      : null;

  useEffect(() => {
    if (!currentItem) {
      setNoteContext(null);
      return;
    }
    if (selectedUid !== currentItem.uid) {
      setSelectedUid(currentItem.uid);
    }
    const cid = chunkIdForGroup(currentItem.groupId);
    if (!isCorpusChunkLoaded(pack.slug, cid)) {
      void fetchCorpusChunk(pack, cid).then(() => setChunkVersion((v) => v + 1));
    }
    const author = getAuthor(currentItem);
    const docKey = `${pack.slug}/${currentItem.workId}`;
    setNoteContext({
      docKey,
      title: `《${currentItem.title}》`,
      topic: pack.slug,
      topicTitle: pack.slug === 'gd-yuwen' ? '语文课文全集' : pack.title,
      author,
      url: `/kb/${encodeURIComponent(pack.slug)}?uid=${encodeURIComponent(currentItem.uid)}`
    });
    if (pack.slug === 'gd-yuwen') {
      saveYuwenProgress(currentItem.uid, currentItem.groupId);
      recordRecentKey(`yuwen:${currentItem.uid}`);
    } else {
      recordRecentKey(`pack:${pack.slug}`);
    }
    if (paneOriginalRef.current) paneOriginalRef.current.scrollTop = 0;
    if (paneNotesRef.current) paneNotesRef.current.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.uid, pack.slug, setNoteContext]);

  // Keyboard ↑/↓ navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (drawerOpen || accountModalOpen || commandOpen || createPackModalOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (filteredItems.length === 0 || effectiveIdx === -1) return;
      const next = e.key === 'ArrowDown' ? effectiveIdx + 1 : effectiveIdx - 1;
      if (next >= 0 && next < filteredItems.length) {
        e.preventDefault();
        setSelectedUid(filteredItems[next].uid);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredItems, effectiveIdx, drawerOpen, accountModalOpen, commandOpen, createPackModalOpen]);

  const groups = useMemo(() => {
    const res: Array<{ label: string; items: CorpusItem[] }> = [];
    let lastKey = '';
    filteredItems.forEach((l) => {
      const gKey = currentGroup === 'ALL' ? `${l.groupName} · ${l.catLabel}` : l.catLabel;
      if (gKey !== lastKey) {
        lastKey = gKey;
        res.push({ label: gKey, items: [] });
      }
      res[res.length - 1].items.push(l);
    });
    return res;
  }, [filteredItems, currentGroup]);

  if (loadError) {
    return (
      <main className="page-main">
        <div className="empty-box">{loadError}</div>
      </main>
    );
  }

  if (!indexData) {
    return <div className="state-center">正在加载《{pack.title}》索引…</div>;
  }

  const work = currentItem ? getCachedCorpusWork(pack.slug, currentItem.workId) : undefined;
  const currentDocKey = currentItem ? `${pack.slug}/${currentItem.workId}` : '';
  const itemNote = currentDocKey ? notesMap[currentDocKey] : undefined;
  const isClassical = currentItem ? classicalCats.includes(currentItem.catType) : false;

  return (
    <div className="yuwen-shell">
      <aside className="yuwen-sidebar" aria-label="语料分组导航">
        <div className="yuwen-sidebar-head">
          <h1>{pack.title}</h1>
          <span>
            收录 {indexData.allItems.length.toLocaleString()} {unitLabel}
          </span>
        </div>
        <div className="grade-scroll">
          <ul className="grade-list">
            <li>
              <button
                type="button"
                className={`grade-btn${currentGroup === 'ALL' ? ' active' : ''}`}
                onClick={() => {
                  setCurrentGroup('ALL');
                  preloadAll();
                }}
              >
                <span>{allGroupsLabel}</span>
                <span className="grade-count">{indexData.allItems.length}</span>
              </button>
            </li>
            {indexData.groupMeta.map((g, i) => {
              const prevStage = i > 0 ? indexData.groupMeta[i - 1].stage : '';
              return (
                <div key={g.id}>
                  {g.stage !== prevStage && <li className="nav-section-title">{g.stage}</li>}
                  <li>
                    <button
                      type="button"
                      className={`grade-btn${currentGroup === g.id ? ' active' : ''}`}
                      onClick={() => {
                        setCurrentGroup(g.id);
                        void fetchCorpusChunk(pack, g.id).then(() => setChunkVersion((v) => v + 1));
                      }}
                    >
                      <span>{g.name}</span>
                      <span className="grade-count">{g.count}</span>
                    </button>
                  </li>
                </div>
              );
            })}
            {indexData.supplementItems.length > 0 && (
              <>
                <li className="nav-section-title">{supplementLabel}</li>
                <li>
                  <button
                    type="button"
                    className={`grade-btn${currentGroup === 'COASTAL' ? ' active' : ''}`}
                    onClick={() => {
                      setCurrentGroup('COASTAL');
                      setCurrentCat('ALL');
                      void fetchCorpusChunk(pack, 'coastal').then(() =>
                        setChunkVersion((v) => v + 1)
                      );
                    }}
                  >
                    <span>{supplementGroupName}</span>
                    <span className="grade-count">{indexData.supplementItems.length}</span>
                  </button>
                </li>
              </>
            )}
          </ul>
        </div>
      </aside>

      <div className="yuwen-main">
        <div className="yuwen-filterbar">
          <input
            type="search"
            className="text-input yuwen-search"
            placeholder={searchPlaceholder}
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              if (e.target.value.trim()) preloadAll();
            }}
          />
          <div className="yuwen-pills">
            {categories.map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`pill${currentCat === val ? ' active' : ''}`}
                disabled={currentGroup === 'COASTAL'}
                onClick={() => setCurrentCat(val)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="count-note">
            显示 {filteredItems.length.toLocaleString()} {unitLabel}
          </span>
        </div>

        <div className="yuwen-workspace">
          <aside className="lesson-nav" aria-label="篇目列表">
            {groups.length === 0 ? (
              <div style={{ padding: 20, fontSize: 13, color: 'var(--text-muted)', textAlign: 'center' }}>
                没有匹配的篇目
              </div>
            ) : (
              groups.map((grp) => (
                <div key={grp.label}>
                  <div className="nav-group-head">
                    <span>{grp.label}</span>
                    <span>{grp.items.length}</span>
                  </div>
                  {grp.items.map((l) => {
                    const active = currentItem?.uid === l.uid;
                    const hasNote = Boolean(notesMap[`${pack.slug}/${l.workId}`]);
                    return (
                      <button
                        key={l.uid}
                        type="button"
                        className={`lesson-item${active ? ' active' : ''}`}
                        onClick={() => setSelectedUid(l.uid)}
                      >
                        <span className="lesson-item-idx">{l.idxInCat}.</span>
                        <span className="lesson-item-main">
                          <span className="lesson-item-title-row">
                            <span className="lesson-item-title">《{l.title}》</span>
                            {hasNote && <span className="lesson-note-dot" title="已写感悟" />}
                          </span>
                          <div className="lesson-item-author">{getAuthor(l)}</div>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </aside>

          <div className="reader-split">
            <section className="pane-original" ref={paneOriginalRef} aria-label="篇目原文">
              {!currentItem ? (
                <div className="empty-box">未找到符合当前筛选条件的篇目。</div>
              ) : (
                <>
                  <div className="article-meta">
                    <span className="meta-grade">{`${currentItem.stage} · ${currentItem.groupName}`}</span>
                    <span className={`badge ${catTagClass(currentItem.catType)}`}>
                      {currentItem.catLabel}
                    </span>
                  </div>
                  <h2 className="article-title">《{currentItem.title}》</h2>
                  <div className="article-author">{getAuthor(currentItem)}</div>

                  {!work ? (
                    <div style={{ color: 'var(--text-muted)', padding: '24px 0' }}>正在按需加载该分组内容…</div>
                  ) : !work.t ? (
                    <div style={{ color: 'var(--text-muted)', padding: '24px 0' }}>该篇正文暂缺</div>
                  ) : shouldCenterPoetry(currentItem, work.t, centerPoetryCats) ? (
                    <div className="article-body is-poetry">{work.t}</div>
                  ) : work.t.split(/\n+/).filter((p) => p.trim()).length >= 2 ? (
                    <div className="article-body is-prose">
                      {work.t
                        .split(/\n+/)
                        .map((p) => p.trim())
                        .filter(Boolean)
                        .map((p, i) => (
                          <p key={i}>{p}</p>
                        ))}
                    </div>
                  ) : (
                    <div className="article-body">{work.t}</div>
                  )}

                  <nav className="article-pager" aria-label="篇目切换">
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      disabled={!prevItem}
                      onClick={() => prevItem && setSelectedUid(prevItem.uid)}
                    >
                      {prevItem ? `← 《${prevItem.title}》` : '← 已是第一篇'}
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      disabled={!nextItem}
                      onClick={() => nextItem && setSelectedUid(nextItem.uid)}
                    >
                      {nextItem ? `《${nextItem.title}》 →` : '已是最后一篇 →'}
                    </button>
                  </nav>
                </>
              )}
            </section>

            <aside className="pane-notes" ref={paneNotesRef} aria-label="译文与注释说明">
              <div className="notes-pane-header">
                <span>{isClassical ? '译文、译注与背景说明' : '注释与背景说明'}</span>
                {currentItem && (
                  <button
                    type="button"
                    className="orig-link"
                    onClick={() => setDrawerOpen(true)}
                  >
                    {itemNote ? '编辑感悟 →' : '写感悟 →'}
                  </button>
                )}
              </div>

              {itemNote && (
                <div className="yuwen-note-preview">
                  <div className="yuwen-note-preview-head">
                    <span>我的感悟 · {itemNote.updatedAtDisplay}</span>
                    {itemNote.status && <span className="badge badge-star">{itemNote.status}</span>}
                  </div>
                  <div className="yuwen-note-preview-body">{itemNote.body || '（仅标记状态）'}</div>
                </div>
              )}

              {!currentItem ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>选择左侧篇目查看译文与注释。</div>
              ) : !work ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>正在加载译文与注释…</div>
              ) : (
                <>
                  {work.tr && (
                    <section className="note-card note-translation">
                      <h3 className="note-card-title">{sections.translation || '白话译文'}</h3>
                      <div className="note-translation-text">{work.tr}</div>
                    </section>
                  )}

                  {Array.isArray(work.g) && work.g.length > 0 && (
                    <section className="note-card note-glosses">
                      <h3 className="note-card-title">
                        {isClassical ? sections.gloss || '重点译注' : sections.glossModern || '词句注释'}
                      </h3>
                      <dl>
                        {work.g.map((pair, idx) => (
                          <div key={idx} className="gloss-row">
                            <dt className="gloss-term">{pair[0]}</dt>
                            <dd className="gloss-expl">{pair[1]}</dd>
                          </div>
                        ))}
                      </dl>
                    </section>
                  )}

                  {work.bg && (
                    <section className="note-card note-background">
                      <h3 className="note-card-title">{sections.background || '作者与背景说明'}</h3>
                      <div className="note-bg-text">{work.bg}</div>
                    </section>
                  )}

                  {!work.tr && (!Array.isArray(work.g) || work.g.length === 0) && !work.bg && sections.empty && (
                    <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 12 }}>
                      {sections.empty}
                    </div>
                  )}

                  <BacklinksPanel
                    docKey={currentDocKey}
                    title={currentItem.title}
                    bodyText={itemNote?.body || ''}
                    navigate={navigate}
                    compact
                  />
                </>
              )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
