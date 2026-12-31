import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BacklinksPanel } from '../components/BacklinksPanel';
import { useKnowledge } from '../context/KnowledgeContext';
import {
  fetchCorpusChunk,
  getCachedCorpusIndex,
  getCachedCorpusWork,
  isCorpusChunkLoaded,
  loadCorpusIndex,
  preloadAllCorpusChunks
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
  if (
    catType === '识字与蒙学韵文' ||
    catType === '唐诗' ||
    catType === '重大事件与社会变迁' ||
    catType === '哲学与方法论'
  ) {
    return 'badge-read';
  }
  if (
    catType === '古诗词曲与古典戏曲' ||
    catType === '宋词' ||
    catType === '关键会议与政治路线' ||
    catType === '科学社会主义与党建'
  ) {
    return 'badge-star';
  }
  if (
    catType === '文言文' ||
    catType === '古赋与歌行' ||
    catType === '重要文献与理论纲领' ||
    catType === '政治经济学'
  ) {
    return 'badge-app';
  }
  if (catType === '补充史料') return 'badge-external';
  if (
    catType === '宋诗' ||
    catType === '武装斗争与重要战役' ||
    catType === '革命战略与实践'
  ) {
    return 'badge-cat';
  }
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
  const fmtTitle = useCallback(
    (t: string) => (cfg.wrapTitleBookMarks === false ? t : `《${t}》`),
    [cfg.wrapTitleBookMarks]
  );

  const [indexData, setIndexData] = useState<CorpusIndexSummary | null>(() =>
    getCachedCorpusIndex(pack.slug)
  );
  const [loadError, setLoadError] = useState('');
  const [chunkVersion, setChunkVersion] = useState(0);
  const [chunkErrors, setChunkErrors] = useState<Record<string, boolean>>({});
  const [currentGroup, setCurrentGroup] = useState('');
  const [currentCat, setCurrentCat] = useState('ALL');
  const [keyword, setKeyword] = useState('');
  const [selectedUid, setSelectedUid] = useState('');
  const [mobileCatalogOpen, setMobileCatalogOpen] = useState(false);
  const [mobileCatalogTab, setMobileCatalogTab] = useState<'groups' | 'items'>('items');
  const [mobileGroupKeyword, setMobileGroupKeyword] = useState('');
  const lessonNavRef = useRef<HTMLElement>(null);
  const mobileListRef = useRef<HTMLDivElement>(null);
  const paneOriginalRef = useRef<HTMLElement>(null);
  const paneNotesRef = useRef<HTMLElement>(null);

  const urlUid = useMemo(() => new URLSearchParams(search).get('uid') || '', [search]);

  const loadChunkWithState = useCallback(
    (cid: string) => {
      if (!cid || cid === 'ALL') return;
      setChunkErrors((prev) => (prev[cid] ? { ...prev, [cid]: false } : prev));
      void fetchCorpusChunk(pack, cid).then((ok) => {
        if (ok) {
          setChunkVersion((v) => v + 1);
          setChunkErrors((prev) => (prev[cid] ? { ...prev, [cid]: false } : prev));
        } else {
          setChunkErrors((prev) => ({ ...prev, [cid]: true }));
        }
      });
    },
    [pack]
  );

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

  const shouldAutoPreload = useMemo(
    () => (indexData ? (cfg.autoPreload ?? indexData.groupMeta.length <= 20) : false),
    [cfg.autoPreload, indexData]
  );

  // Resolve initial UID from query string or cloud-synced progress, then optionally preload all chunks in background
  useEffect(() => {
    if (!indexData) return;
    const isYuwen = pack.slug === 'gd-yuwen';
    const targetUid = urlUid || (isYuwen ? prefs.lastYuwenUid : '');
    let priorityChunk = indexData.groupMeta[0]?.id || '';

    if (targetUid) {
      const hit =
        indexData.allItems.find((l) => l.uid === targetUid) ||
        indexData.supplementItems.find((l) => l.uid === targetUid);
      if (hit) {
        setCurrentGroup(hit.groupId);
        setSelectedUid(hit.uid);
        priorityChunk = chunkIdForGroup(hit.groupId);
      }
    } else if (priorityChunk) {
      setCurrentGroup((cur) => cur || priorityChunk);
    }

    let cancelled = false;
    const startBackgroundPreload = () => {
      if (cancelled || !shouldAutoPreload) return;
      void preloadAllCorpusChunks(pack, indexData, () => {
        if (!cancelled) setChunkVersion((v) => v + 1);
      }).then(() => {
        if (!cancelled) {
          setChunkVersion((v) => v + 1);
          notifyCorpusIndexLoaded();
        }
      });
    };

    if (priorityChunk) {
      void fetchCorpusChunk(pack, priorityChunk).then((ok) => {
        if (cancelled) return;
        if (ok) {
          setChunkVersion((v) => v + 1);
        } else {
          setChunkErrors((prev) => ({ ...prev, [priorityChunk]: true }));
        }
        startBackgroundPreload();
      });
    } else {
      startBackgroundPreload();
    }

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [indexData, pack.slug, urlUid, shouldAutoPreload]);

  const preloadAll = useCallback(() => {
    if (!indexData) return;
    void preloadAllCorpusChunks(pack, indexData, () => {
      setChunkVersion((v) => v + 1);
    }).then(() => {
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
      loadChunkWithState(cid);
    }
    const author = getAuthor(currentItem);
    const docKey = `${pack.slug}/${currentItem.workId}`;
    setNoteContext({
      docKey,
      title: fmtTitle(currentItem.title),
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
    window.requestAnimationFrame(() => {
      const activeEl = lessonNavRef.current?.querySelector('.lesson-item.active');
      if (activeEl instanceof HTMLElement) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentItem?.uid, pack.slug, setNoteContext]);

  // Keyboard ↑/↓ navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (drawerOpen || accountModalOpen || commandOpen || createPackModalOpen || mobileCatalogOpen) return;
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
  }, [filteredItems, effectiveIdx, drawerOpen, accountModalOpen, commandOpen, createPackModalOpen, mobileCatalogOpen]);

  // Close mobile catalog drawer on Escape & lock background scroll
  useEffect(() => {
    if (!mobileCatalogOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileCatalogOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    window.requestAnimationFrame(() => {
      if (mobileCatalogTab === 'items') {
        const activeEl = mobileListRef.current?.querySelector('.lesson-item.active');
        if (activeEl instanceof HTMLElement) {
          activeEl.scrollIntoView({ block: 'center' });
        }
      }
    });
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onEsc);
    };
  }, [mobileCatalogOpen, mobileCatalogTab]);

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

  const filteredGroupMeta = useMemo(() => {
    if (!indexData) return [];
    const gkw = mobileGroupKeyword.trim().toLowerCase();
    if (!gkw) return indexData.groupMeta;
    return indexData.groupMeta.filter(
      (g) => g.name.toLowerCase().includes(gkw) || g.stage.toLowerCase().includes(gkw)
    );
  }, [indexData, mobileGroupKeyword]);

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

  const activeChunkId = currentItem ? chunkIdForGroup(currentItem.groupId) : '';
  const activeChunkFailed = Boolean(activeChunkId && chunkErrors[activeChunkId]);
  const work = currentItem ? getCachedCorpusWork(pack.slug, currentItem.workId) : undefined;
  const currentDocKey = currentItem ? `${pack.slug}/${currentItem.workId}` : '';
  const itemNote = currentDocKey ? notesMap[currentDocKey] : undefined;
  const isClassical = currentItem ? classicalCats.includes(currentItem.catType) : false;
  const currentGroupLabel =
    currentGroup === 'ALL'
      ? allGroupsLabel
      : currentGroup === 'COASTAL'
        ? supplementGroupName
        : indexData.groupMeta.find((g) => g.id === currentGroup)?.name || pack.title;

  const selectItemAndScroll = (uid: string) => {
    setSelectedUid(uid);
    setMobileCatalogOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="yuwen-shell">
      <div className="mobile-corpus-bar" role="region" aria-label="移动端阅读工具栏">
        <button
          type="button"
          className="mobile-corpus-menu-btn"
          onClick={() => {
            setMobileCatalogTab('items');
            setMobileCatalogOpen(true);
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="3" y1="6" x2="21" y2="6" />
            <line x1="3" y1="12" x2="21" y2="12" />
            <line x1="3" y1="18" x2="21" y2="18" />
          </svg>
          <span className="mobile-corpus-label">{currentGroupLabel}</span>
          <span className="mobile-corpus-pos">
            {filteredItems.length > 0 && effectiveIdx >= 0
              ? `${effectiveIdx + 1}/${filteredItems.length}`
              : '0'}
          </span>
        </button>

        <div className="mobile-corpus-actions">
          <button
            type="button"
            className="hub-btn hub-btn-sm"
            onClick={() => {
              const el = document.getElementById('corpus-notes-pane');
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          >
            解析
          </button>
          <button
            type="button"
            className="hub-btn hub-btn-sm"
            onClick={() => setDrawerOpen(true)}
          >
            {itemNote ? <span className="sync-dot on" style={{ background: 'var(--primary)' }} /> : null}
            <span>感悟</span>
          </button>
        </div>
      </div>

      {mobileCatalogOpen && (
        <div
          className="mobile-drawer-backdrop"
          onClick={() => setMobileCatalogOpen(false)}
          role="presentation"
        >
          <aside
            className="mobile-catalog-drawer"
            onClick={(e) => e.stopPropagation()}
            aria-label="目录与篇目切换"
          >
            <div className="mobile-drawer-head">
              <div>
                <strong>{pack.title}</strong>
                <span>
                  收录 {indexData.allItems.length.toLocaleString()} {unitLabel}
                </span>
              </div>
              <button
                type="button"
                className="snw-close"
                aria-label="关闭目录"
                onClick={() => setMobileCatalogOpen(false)}
              >
                ×
              </button>
            </div>

            <div className="mobile-drawer-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={mobileCatalogTab === 'groups'}
                className={`mobile-drawer-tab${mobileCatalogTab === 'groups' ? ' active' : ''}`}
                onClick={() => setMobileCatalogTab('groups')}
              >
                分组 ({indexData.groupMeta.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mobileCatalogTab === 'items'}
                className={`mobile-drawer-tab${mobileCatalogTab === 'items' ? ' active' : ''}`}
                onClick={() => setMobileCatalogTab('items')}
              >
                篇目列表 ({filteredItems.length})
              </button>
            </div>

            {mobileCatalogTab === 'groups' ? (
              <div className="mobile-drawer-pane">
                {indexData.groupMeta.length > 10 && (
                  <div className="mobile-drawer-search">
                    <input
                      type="search"
                      className="text-input"
                      placeholder="快速筛选人物 / 分组…"
                      value={mobileGroupKeyword}
                      onChange={(e) => setMobileGroupKeyword(e.target.value)}
                    />
                  </div>
                )}
                <div className="mobile-drawer-scroll">
                  <ul className="grade-list">
                    {!mobileGroupKeyword.trim() && (
                      <li>
                        <button
                          type="button"
                          className={`grade-btn${currentGroup === 'ALL' ? ' active' : ''}`}
                          onClick={() => {
                            setCurrentGroup('ALL');
                            preloadAll();
                            setMobileCatalogTab('items');
                          }}
                        >
                          <span>{allGroupsLabel}</span>
                          <span className="grade-count">{indexData.allItems.length}</span>
                        </button>
                      </li>
                    )}
                    {filteredGroupMeta.map((g, i) => {
                      const prevStage = i > 0 ? filteredGroupMeta[i - 1].stage : '';
                      return (
                        <div key={g.id}>
                          {g.stage !== prevStage && <li className="nav-section-title">{g.stage}</li>}
                          <li>
                            <button
                              type="button"
                              className={`grade-btn${currentGroup === g.id ? ' active' : ''}`}
                              onClick={() => {
                                setCurrentGroup(g.id);
                                setCurrentCat('ALL');
                                loadChunkWithState(g.id);
                                setMobileCatalogTab('items');
                              }}
                            >
                              <span>{g.name}</span>
                              <span className="grade-count">{g.count}</span>
                            </button>
                          </li>
                        </div>
                      );
                    })}
                    {!mobileGroupKeyword.trim() && indexData.supplementItems.length > 0 && (
                      <>
                        <li className="nav-section-title">{supplementLabel}</li>
                        <li>
                          <button
                            type="button"
                            className={`grade-btn${currentGroup === 'COASTAL' ? ' active' : ''}`}
                            onClick={() => {
                              setCurrentGroup('COASTAL');
                              setCurrentCat('ALL');
                              loadChunkWithState('coastal');
                              setMobileCatalogTab('items');
                            }}
                          >
                            <span>{supplementGroupName}</span>
                            <span className="grade-count">{indexData.supplementItems.length}</span>
                          </button>
                        </li>
                      </>
                    )}
                    {filteredGroupMeta.length === 0 && (
                      <li style={{ padding: 20, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
                        没有匹配的分组
                      </li>
                    )}
                  </ul>
                </div>
              </div>
            ) : (
              <div className="mobile-drawer-pane">
                <div className="mobile-drawer-search">
                  <input
                    type="search"
                    className="text-input"
                    placeholder={searchPlaceholder}
                    value={keyword}
                    onChange={(e) => {
                      setKeyword(e.target.value);
                      if (e.target.value.trim() && (shouldAutoPreload || currentGroup === 'ALL')) {
                        preloadAll();
                      }
                    }}
                  />
                  <div className="mobile-drawer-pills">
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
                  {keyword.trim() &&
                    !shouldAutoPreload &&
                    indexData.groupMeta.some((g) => !isCorpusChunkLoaded(pack.slug, g.id)) && (
                      <button
                        type="button"
                        className="orig-link"
                        style={{ fontSize: 12, textAlign: 'left', padding: '2px 0' }}
                        onClick={preloadAll}
                      >
                        加载全文以深度检索 →
                      </button>
                    )}
                </div>
                <div className="mobile-drawer-scroll" ref={mobileListRef}>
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
                              onClick={() => selectItemAndScroll(l.uid)}
                            >
                              <span className="lesson-item-idx">{l.idxInCat}.</span>
                              <span className="lesson-item-main">
                                <span className="lesson-item-title-row">
                                  <span className="lesson-item-title">{fmtTitle(l.title)}</span>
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
                </div>
              </div>
            )}
          </aside>
        </div>
      )}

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
                        loadChunkWithState(g.id);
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
                      loadChunkWithState('coastal');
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
              if (e.target.value.trim() && (shouldAutoPreload || currentGroup === 'ALL')) {
                preloadAll();
              }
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
            {keyword.trim() &&
              !shouldAutoPreload &&
              indexData.groupMeta.some((g) => !isCorpusChunkLoaded(pack.slug, g.id)) && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="orig-link"
                    style={{ fontSize: 12, padding: 0, background: 'none', border: 'none', cursor: 'pointer' }}
                    onClick={preloadAll}
                  >
                    加载全文以深度检索
                  </button>
                </>
              )}
          </span>
        </div>

        <div className="yuwen-workspace">
          <aside className="lesson-nav" ref={lessonNavRef} aria-label="篇目列表">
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
                            <span className="lesson-item-title">{fmtTitle(l.title)}</span>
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
                  <h2 className="article-title">{fmtTitle(currentItem.title)}</h2>
                  <div className="article-author">{getAuthor(currentItem)}</div>

                  {!work && activeChunkFailed ? (
                    <div className="article-loading-state">
                      <span>正文加载失败（可能是网络波动或登录态过期）。</span>
                      <button
                        type="button"
                        className="hub-btn hub-btn-sm"
                        onClick={() => loadChunkWithState(activeChunkId)}
                      >
                        重试加载
                      </button>
                    </div>
                  ) : !work ? (
                    <div className="article-loading-state">正在加载篇目正文…</div>
                  ) : !work.t ? (
                    <div className="article-loading-state">该篇正文暂缺</div>
                  ) : shouldCenterPoetry(currentItem, work.t, centerPoetryCats) ? (
                    <div className="article-body is-poetry">{work.t}</div>
                  ) : centerPoetryCats.includes(currentItem.catType) ? (
                    <div className="article-body is-poetry-long">{work.t}</div>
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
                      onClick={() => prevItem && selectItemAndScroll(prevItem.uid)}
                    >
                      {prevItem ? `← ${fmtTitle(prevItem.title)}` : '← 已是第一篇'}
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      disabled={!nextItem}
                      onClick={() => nextItem && selectItemAndScroll(nextItem.uid)}
                    >
                      {nextItem ? `${fmtTitle(nextItem.title)} →` : '已是最后一篇 →'}
                    </button>
                  </nav>
                </>
              )}
            </section>

            <aside id="corpus-notes-pane" className="pane-notes" ref={paneNotesRef} aria-label="译文与注释说明">
              <div className="notes-pane-header">
                <span>
                  {sections.paneTitle || (isClassical ? '译文、译注与背景说明' : '注释与背景说明')}
                </span>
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
              ) : !work && activeChunkFailed ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>译文与注释加载失败，请点击左侧「重试加载」。</div>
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
