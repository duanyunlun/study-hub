import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import type { YuwenGradeMeta, YuwenLesson, YuwenWork } from '../lib/types';

interface YuwenReaderPageProps {
  search: string;
}

interface YuwenIndexData {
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

// Module-level cache so returning to /yuwen inside the SPA is instantaneous
let cachedIndex: {
  allLessons: YuwenLesson[];
  coastalLessons: YuwenLesson[];
  gradeMeta: YuwenGradeMeta[];
  workMeta: Record<string, [string, ...string[]]>;
} | null = null;
const cachedWorks: Record<string, YuwenWork> = Object.create(null);
const loadedChunks = new Set<string>();
const inflightChunks: Record<string, Promise<boolean> | undefined> = Object.create(null);

function chunkIdForGrade(gradeId: string): string {
  return gradeId === 'COASTAL' ? 'coastal' : gradeId;
}

function fetchChunk(chunkId: string): Promise<boolean> {
  if (!chunkId || chunkId === 'ALL') return Promise.resolve(true);
  if (loadedChunks.has(chunkId)) return Promise.resolve(true);
  const existing = inflightChunks[chunkId];
  if (existing) return existing;

  const p = fetch(`/lib/gd-yuwen/data/${chunkId}.json`, { credentials: 'same-origin' })
    .then((r) => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json() as Promise<Record<string, YuwenWork>>;
    })
    .then((obj) => {
      Object.keys(obj).forEach((wid) => {
        cachedWorks[wid] = obj[wid];
      });
      loadedChunks.add(chunkId);
      delete inflightChunks[chunkId];
      return true;
    })
    .catch(() => {
      delete inflightChunks[chunkId];
      return false;
    });
  inflightChunks[chunkId] = p;
  return p;
}

function catTagClass(catType: string): string {
  if (catType === '识字与蒙学韵文') return 'badge-read';
  if (catType === '古诗词曲与古典戏曲') return 'badge-star';
  if (catType === '文言文') return 'badge-app';
  if (catType === '补充史料') return 'badge-external';
  return 'badge-cat';
}

function shouldCenterPoetry(lesson: YuwenLesson, text: string): boolean {
  if (lesson.catType !== '古诗词曲与古典戏曲' && lesson.catType !== '识字与蒙学韵文') return false;
  if (!text || text.length > 260) return false;
  if (
    lesson.title.includes('（并序）') ||
    lesson.title.includes('戏') ||
    lesson.title.includes('窦娥冤') ||
    lesson.title.includes('游园')
  ) {
    return false;
  }
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  return lines.reduce((m, s) => Math.max(m, s.length), 0) <= 34;
}

const CATEGORIES = [
  ['ALL', '全部体裁'],
  ['识字与蒙学韵文', '识字与蒙学韵文'],
  ['现代文与白话小说', '现代文与白话小说'],
  ['古诗词曲与古典戏曲', '古诗词曲与古典戏曲'],
  ['文言文', '文言文']
] as const;

export function YuwenReaderPage({ search }: YuwenReaderPageProps) {
  const {
    notesMap,
    prefs,
    drawerOpen,
    accountModalOpen,
    commandOpen,
    setDrawerOpen,
    setNoteContext,
    recordRecentKey,
    saveYuwenProgress
  } = useKnowledge();

  const [ready, setReady] = useState(Boolean(cachedIndex));
  const [loadError, setLoadError] = useState('');
  const [chunkVersion, setChunkVersion] = useState(0);
  const [currentGrade, setCurrentGrade] = useState('g1');
  const [currentCat, setCurrentCat] = useState('ALL');
  const [keyword, setKeyword] = useState('');
  const [selectedUid, setSelectedUid] = useState('');
  const preloadStartedRef = useRef(false);
  const paneOriginalRef = useRef<HTMLElement>(null);
  const paneNotesRef = useRef<HTMLElement>(null);

  const urlUid = useMemo(() => new URLSearchParams(search).get('uid') || '', [search]);

  // Initial index fetch (instant on subsequent visits)
  useEffect(() => {
    document.title = '语文课文全集 · 个人知识库';
    if (cachedIndex) {
      setReady(true);
      return;
    }
    let alive = true;
    fetch('/lib/gd-yuwen/data/index.json', { credentials: 'same-origin' })
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json() as Promise<YuwenIndexData>;
      })
      .then((idxData) => {
        if (!alive) return;
        const allLessons: YuwenLesson[] = [];
        const coastalLessons: YuwenLesson[] = [];
        const gradeMeta: YuwenGradeMeta[] = [];
        const lmap = idxData.lessonMap || {};

        (idxData.curriculum || []).forEach((g) => {
          let total = 0;
          g.categories.forEach((cat) => {
            total += cat.items.length;
            cat.items.forEach((title, idx) => {
              const uid = `${g.id}_${cat.type}_${idx}`;
              allLessons.push({
                uid,
                workId: lmap[uid] || '',
                gradeId: g.id,
                stage: g.stage,
                gradeName: g.grade,
                catType: cat.type,
                catLabel: cat.label,
                idxInCat: idx + 1,
                title
              });
            });
          });
          gradeMeta.push({ id: g.id, stage: g.stage, name: g.grade, count: total });
        });

        (idxData.coastal || []).forEach((item, idx) => {
          coastalLessons.push({
            uid: `COASTAL_${idx}`,
            workId: item.workId,
            gradeId: 'COASTAL',
            stage: '补充史料',
            gradeName: '广东沿海版未定年级篇目',
            catType: '补充史料',
            catLabel: '广东沿海版史料',
            idxInCat: idx + 1,
            title: item.title
          });
        });

        cachedIndex = {
          allLessons,
          coastalLessons,
          gradeMeta,
          workMeta: idxData.meta || {}
        };
        setReady(true);
      })
      .catch(() => {
        if (alive) setLoadError('加载语文索引失败，请刷新重试。');
      });
    return () => {
      alive = false;
    };
  }, []);

  // Resolve initial UID from query string or cloud-synced progress
  useEffect(() => {
    if (!ready || !cachedIndex) return;
    const targetUid = urlUid || prefs.lastYuwenUid;
    if (targetUid) {
      const hit =
        cachedIndex.allLessons.find((l) => l.uid === targetUid) ||
        cachedIndex.coastalLessons.find((l) => l.uid === targetUid);
      if (hit) {
        setCurrentGrade(hit.gradeId);
        setSelectedUid(hit.uid);
        void fetchChunk(chunkIdForGrade(hit.gradeId)).then(() => setChunkVersion((v) => v + 1));
        return;
      }
    }
    void fetchChunk('g1').then(() => setChunkVersion((v) => v + 1));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, urlUid]);

  const preloadAll = useCallback(() => {
    if (!cachedIndex || preloadStartedRef.current) return;
    const ids = cachedIndex.gradeMeta.map((g) => g.id).concat(['coastal']);
    const pending = ids.filter((id) => !loadedChunks.has(id));
    if (pending.length === 0) return;
    preloadStartedRef.current = true;
    let idx = 0;
    const worker = async () => {
      while (idx < pending.length) {
        const cid = pending[idx++];
        await fetchChunk(cid);
      }
    };
    Promise.all([worker(), worker(), worker()]).then(() => {
      preloadStartedRef.current = false;
      setChunkVersion((v) => v + 1);
    });
  }, []);

  const getAuthor = useCallback((lesson: YuwenLesson): string => {
    const w = cachedWorks[lesson.workId];
    if (w && w.a) return w.a;
    const m = cachedIndex?.workMeta[lesson.workId];
    return (m && m[0]) || '佚名';
  }, []);

  const filteredLessons = useMemo(() => {
    if (!cachedIndex) return [];
    const kw = keyword.trim().toLowerCase();
    const pool =
      currentGrade === 'COASTAL'
        ? cachedIndex.coastalLessons
        : currentGrade === 'ALL'
          ? cachedIndex.allLessons
          : cachedIndex.allLessons.filter((l) => l.gradeId === currentGrade);

    return pool.filter((l) => {
      if (currentGrade !== 'COASTAL' && currentCat !== 'ALL' && l.catType !== currentCat) return false;
      if (kw) {
        const w = cachedWorks[l.workId];
        const hitTitle = l.title.toLowerCase().includes(kw);
        const hitAuthor = getAuthor(l).toLowerCase().includes(kw);
        const hitText = Boolean(w?.t && w.t.toLowerCase().includes(kw));
        const hitTr = Boolean(w?.tr && w.tr.toLowerCase().includes(kw));
        if (!hitTitle && !hitAuthor && !hitText && !hitTr) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, currentGrade, currentCat, keyword, chunkVersion, getAuthor]);

  const activeIdx = filteredLessons.findIndex((l) => l.uid === selectedUid);
  const currentLesson =
    activeIdx >= 0 ? filteredLessons[activeIdx] : filteredLessons[0] || null;
  const effectiveIdx = activeIdx >= 0 ? activeIdx : currentLesson ? 0 : -1;

  const prevLesson = effectiveIdx > 0 ? filteredLessons[effectiveIdx - 1] : null;
  const nextLesson =
    effectiveIdx >= 0 && effectiveIdx < filteredLessons.length - 1
      ? filteredLessons[effectiveIdx + 1]
      : null;

  // Ensure selectedUid stays aligned & chunk loaded
  useEffect(() => {
    if (!currentLesson) {
      setNoteContext(null);
      return;
    }
    if (selectedUid !== currentLesson.uid) {
      setSelectedUid(currentLesson.uid);
    }
    const cid = chunkIdForGrade(currentLesson.gradeId);
    if (!loadedChunks.has(cid)) {
      void fetchChunk(cid).then(() => setChunkVersion((v) => v + 1));
    }
    const author = getAuthor(currentLesson);
    setNoteContext({
      docKey: `gd-yuwen/${currentLesson.workId}`,
      title: `《${currentLesson.title}》`,
      topic: 'gd-yuwen',
      topicTitle: '语文课文全集',
      author,
      url: `/yuwen?uid=${encodeURIComponent(currentLesson.uid)}`
    });
    saveYuwenProgress(currentLesson.uid, currentLesson.gradeId);
    recordRecentKey(`yuwen:${currentLesson.uid}`);
    if (paneOriginalRef.current) paneOriginalRef.current.scrollTop = 0;
    if (paneNotesRef.current) paneNotesRef.current.scrollTop = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentLesson?.uid, setNoteContext]);

  // Keyboard ↑/↓ navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (drawerOpen || accountModalOpen || commandOpen) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) return;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      if (filteredLessons.length === 0 || effectiveIdx === -1) return;
      const next = e.key === 'ArrowDown' ? effectiveIdx + 1 : effectiveIdx - 1;
      if (next >= 0 && next < filteredLessons.length) {
        e.preventDefault();
        setSelectedUid(filteredLessons[next].uid);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [filteredLessons, effectiveIdx, drawerOpen, accountModalOpen, commandOpen]);

  const groups = useMemo(() => {
    const res: Array<{ label: string; items: YuwenLesson[] }> = [];
    let lastKey = '';
    filteredLessons.forEach((l) => {
      const gKey = currentGrade === 'ALL' ? `${l.gradeName} · ${l.catLabel}` : l.catLabel;
      if (gKey !== lastKey) {
        lastKey = gKey;
        res.push({ label: gKey, items: [] });
      }
      res[res.length - 1].items.push(l);
    });
    return res;
  }, [filteredLessons, currentGrade]);

  if (loadError) {
    return (
      <main className="page-main">
        <div className="empty-box">{loadError}</div>
      </main>
    );
  }

  if (!ready || !cachedIndex) {
    return <div className="state-center">正在加载语文课文索引…</div>;
  }

  const work = currentLesson ? cachedWorks[currentLesson.workId] : undefined;
  const lessonNote = currentLesson ? notesMap[`gd-yuwen/${currentLesson.workId}`] : undefined;
  const isClassical =
    currentLesson?.catType === '古诗词曲与古典戏曲' || currentLesson?.catType === '文言文';

  return (
    <div className="yuwen-shell">
      <aside className="yuwen-sidebar" aria-label="年级导航">
        <div className="yuwen-sidebar-head">
          <h1>广东语文课文全集</h1>
          <span>收录 {cachedIndex.allLessons.length.toLocaleString()} 篇/首</span>
        </div>
        <div className="grade-scroll">
          <ul className="grade-list">
            <li>
              <button
                type="button"
                className={`grade-btn${currentGrade === 'ALL' ? ' active' : ''}`}
                onClick={() => {
                  setCurrentGrade('ALL');
                  preloadAll();
                }}
              >
                <span>全部十二个年级</span>
                <span className="grade-count">{cachedIndex.allLessons.length}</span>
              </button>
            </li>
            {cachedIndex.gradeMeta.map((g, i) => {
              const prevStage = i > 0 ? cachedIndex!.gradeMeta[i - 1].stage : '';
              return (
                <div key={g.id}>
                  {g.stage !== prevStage && <li className="nav-section-title">{g.stage}</li>}
                  <li>
                    <button
                      type="button"
                      className={`grade-btn${currentGrade === g.id ? ' active' : ''}`}
                      onClick={() => {
                        setCurrentGrade(g.id);
                        void fetchChunk(g.id).then(() => setChunkVersion((v) => v + 1));
                      }}
                    >
                      <span>{g.name}</span>
                      <span className="grade-count">{g.count}</span>
                    </button>
                  </li>
                </div>
              );
            })}
            <li className="nav-section-title">补充史料</li>
            <li>
              <button
                type="button"
                className={`grade-btn${currentGrade === 'COASTAL' ? ' active' : ''}`}
                onClick={() => {
                  setCurrentGrade('COASTAL');
                  setCurrentCat('ALL');
                  void fetchChunk('coastal').then(() => setChunkVersion((v) => v + 1));
                }}
              >
                <span>广东沿海版篇目</span>
                <span className="grade-count">{cachedIndex.coastalLessons.length}</span>
              </button>
            </li>
          </ul>
        </div>
      </aside>

      <div className="yuwen-main">
        <div className="yuwen-filterbar">
          <input
            type="search"
            className="text-input yuwen-search"
            placeholder="搜索篇名、作者、正文或译文…"
            value={keyword}
            onChange={(e) => {
              setKeyword(e.target.value);
              if (e.target.value.trim()) preloadAll();
            }}
          />
          <div className="yuwen-pills">
            {CATEGORIES.map(([val, label]) => (
              <button
                key={val}
                type="button"
                className={`pill${currentCat === val ? ' active' : ''}`}
                disabled={currentGrade === 'COASTAL'}
                onClick={() => setCurrentCat(val)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="count-note">显示 {filteredLessons.length.toLocaleString()} 篇/首</span>
        </div>

        <div className="yuwen-workspace">
          <aside className="lesson-nav" aria-label="课文目录">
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
                    const active = currentLesson?.uid === l.uid;
                    const hasNote = Boolean(notesMap[`gd-yuwen/${l.workId}`]);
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
            <section className="pane-original" ref={paneOriginalRef} aria-label="课文原文">
              {!currentLesson ? (
                <div className="empty-box">未找到符合当前筛选条件的课文。</div>
              ) : (
                <>
                  <div className="article-meta">
                    <span className="meta-grade">{`${currentLesson.stage} · ${currentLesson.gradeName}`}</span>
                    <span className={`badge ${catTagClass(currentLesson.catType)}`}>
                      {currentLesson.catLabel}
                    </span>
                  </div>
                  <h2 className="article-title">《{currentLesson.title}》</h2>
                  <div className="article-author">{getAuthor(currentLesson)}</div>

                  {!work ? (
                    <div style={{ color: 'var(--text-muted)', padding: '24px 0' }}>正在按需加载该年级课文…</div>
                  ) : !work.t ? (
                    <div style={{ color: 'var(--text-muted)', padding: '24px 0' }}>该篇正文暂缺</div>
                  ) : shouldCenterPoetry(currentLesson, work.t) ? (
                    <div className="article-body is-poetry">{work.t}</div>
                  ) : (currentLesson.catType === '现代文与白话小说' || currentLesson.catType === '文言文') &&
                    work.t.split(/\n+/).filter((p) => p.trim()).length >= 2 ? (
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
                      disabled={!prevLesson}
                      onClick={() => prevLesson && setSelectedUid(prevLesson.uid)}
                    >
                      {prevLesson ? `← 《${prevLesson.title}》` : '← 已是第一篇'}
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      disabled={!nextLesson}
                      onClick={() => nextLesson && setSelectedUid(nextLesson.uid)}
                    >
                      {nextLesson ? `《${nextLesson.title}》 →` : '已是最后一篇 →'}
                    </button>
                  </nav>
                </>
              )}
            </section>

            <aside className="pane-notes" ref={paneNotesRef} aria-label="译文与注释说明">
              <div className="notes-pane-header">
                <span>{isClassical ? '译文、译注与背景说明' : '注释与背景说明'}</span>
                {currentLesson && (
                  <button
                    type="button"
                    className="orig-link"
                    onClick={() => setDrawerOpen(true)}
                  >
                    {lessonNote ? '编辑感悟 →' : '写感悟 →'}
                  </button>
                )}
              </div>

              {lessonNote && (
                <div className="yuwen-note-preview">
                  <div className="yuwen-note-preview-head">
                    <span>我的感悟 · {lessonNote.updatedAtDisplay}</span>
                    {lessonNote.status && <span className="badge badge-star">{lessonNote.status}</span>}
                  </div>
                  <div className="yuwen-note-preview-body">{lessonNote.body || '（仅标记状态）'}</div>
                </div>
              )}

              {!currentLesson ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>选择左侧篇目查看译文与注释。</div>
              ) : !work ? (
                <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>正在加载译文与注释…</div>
              ) : (
                <>
                  {work.tr && (
                    <section className="note-card note-translation">
                      <h3 className="note-card-title">白话译文</h3>
                      <div className="note-translation-text">{work.tr}</div>
                    </section>
                  )}

                  {Array.isArray(work.g) && work.g.length > 0 && (
                    <section className="note-card note-glosses">
                      <h3 className="note-card-title">{isClassical ? '重点译注' : '词句注释'}</h3>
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
                      <h3 className="note-card-title">作者与背景说明</h3>
                      <div className="note-bg-text">{work.bg}</div>
                    </section>
                  )}
                </>
              )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
