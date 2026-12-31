import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type MouseEvent
} from 'react';
import { BacklinksPanel } from '../components/BacklinksPanel';
import { WikiLinkPickerModal } from '../components/WikiLinkPickerModal';
import { useKnowledge, type SaveDocInput } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import {
  clampOrder,
  countWords,
  downloadMarkdownFile,
  parseFrontmatterMarkdown,
  parseTags
} from '../lib/helpers';
import { parseMarkdown } from '../lib/markdown';
import { loadStaticAnthologyIndex, loadStaticAnthologyItemBody } from '../lib/packIndex';
import type {
  KnowledgePack,
  StaticAnthologyItem
} from '../lib/types';

interface AnthologyPageProps {
  pack: KnowledgePack;
  search: string;
  navigate: (to: string, replace?: boolean) => void;
}

interface UnifiedArticle {
  id: string;
  docKey: string;
  title: string;
  author: string;
  group: string;
  source: string;
  summary: string;
  tags: string[];
  order: number;
  content: string;
  updated: string;
  pinned: boolean;
  isStatic: boolean;
  rawStatic?: StaticAnthologyItem;
}

const DIR_INPUT_ATTRS = {
  webkitdirectory: '',
  directory: ''
} as InputHTMLAttributes<HTMLInputElement>;

export function AnthologyPage({ pack, search, navigate }: AnthologyPageProps) {
  const {
    docsList,
    collectionsMap,
    notesMap,
    linkRegistry,
    createDoc,
    batchCreateDocs,
    updateDocItem,
    deleteDocItem,
    updateCollection,
    deleteCollection,
    recordRecentKey,
    setNoteContext,
    setDrawerOpen,
    setCommandOpen,
    pushToast
  } = useKnowledge();

  const isCloud = pack.source === 'cloud';
  const collectionObj = isCloud ? collectionsMap[pack.id] : undefined;
  const itemParam = useMemo(() => new URLSearchParams(search).get('item') || '', [search]);

  const [staticItems, setStaticItems] = useState<StaticAnthologyItem[]>([]);
  const [staticLoading, setStaticLoading] = useState(!isCloud);
  const [staticError, setStaticError] = useState('');
  const [staticBodyMap, setStaticBodyMap] = useState<Record<string, string>>({});

  const [selectedId, setSelectedId] = useState(itemParam);
  const [selectedGroup, setSelectedGroup] = useState('ALL');
  const [selectedAuthor, setSelectedAuthor] = useState('ALL');
  const [keyword, setKeyword] = useState('');

  // Editor state (cloud articles only)
  const [isEditing, setIsEditing] = useState(false);
  const [isCreatingArticle, setIsCreatingArticle] = useState(false);
  const [mobileTab, setMobileTab] = useState<'write' | 'preview'>('write');
  const [mobileListOpen, setMobileListOpen] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editAuthor, setEditAuthor] = useState('');
  const [editGroup, setEditGroup] = useState('');
  const [editSource, setEditSource] = useState('');
  const [editOrder, setEditOrder] = useState('0');
  const [editTags, setEditTags] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [editContent, setEditContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelArticle, setConfirmDelArticle] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  // Import refs
  const folderRef = useRef<HTMLInputElement>(null);
  const mdFilesRef = useRef<HTMLInputElement>(null);
  const jsonFileRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);

  // Collection settings modal
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [colTitle, setColTitle] = useState('');
  const [colCat, setColCat] = useState('');
  const [colAuthor, setColAuthor] = useState('');
  const [colSummary, setColSummary] = useState('');
  const [colTags, setColTags] = useState('');
  const [confirmDeleteMode, setConfirmDeleteMode] = useState<'none' | 'choose'>('none');

  // Load static anthology index if needed
  useEffect(() => {
    if (isCloud) {
      setStaticLoading(false);
      setStaticError('');
      return;
    }
    let alive = true;
    setStaticLoading(true);
    setStaticError('');
    loadStaticAnthologyIndex(pack)
      .then((idx) => {
        if (!alive) return;
        setStaticItems(idx.items);
        setStaticLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setStaticError(`加载静态文集《${pack.title}》索引失败。`);
        setStaticLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isCloud, pack]);

  useEffect(() => {
    document.title = `${pack.title} · 个人知识库`;
    recordRecentKey(`pack:${pack.id}`);
  }, [pack.id, pack.title, recordRecentKey]);

  const articles = useMemo<UnifiedArticle[]>(() => {
    if (isCloud) {
      return docsList
        .filter((d) => d.collectionId === pack.id && d.status !== 'archived')
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          if (a.order !== b.order) return a.order - b.order;
          return a.title.localeCompare(b.title, 'zh-CN');
        })
        .map((d) => ({
          id: d.id,
          docKey: `kb/${d.id}`,
          title: d.title,
          author: d.author || pack.defaultAuthor || '',
          group: d.group || '默认章节',
          source: d.source || '',
          summary: d.summary || '',
          tags: d.tags,
          order: d.order,
          content: d.content,
          updated: d.updatedAtDisplay,
          pinned: d.pinned,
          isStatic: false
        }));
    }
    return staticItems
      .map((it, idx) => ({
        id: it.id,
        docKey: `${pack.slug}/${it.id}`,
        title: it.title,
        author: it.author || '',
        group: it.group || '目录',
        source: it.source || '',
        summary: it.summary || '',
        tags: Array.isArray(it.tags) ? it.tags : [],
        order: typeof it.order === 'number' ? it.order : idx + 1,
        content: staticBodyMap[it.id] ?? it.body ?? '',
        updated: it.updated || pack.updated || '',
        pinned: false,
        isStatic: true,
        rawStatic: it
      }))
      .sort((a, b) => a.order - b.order);
  }, [isCloud, docsList, pack.id, pack.defaultAuthor, pack.slug, pack.updated, staticItems, staticBodyMap]);

  const groupsList = useMemo(() => {
    const out: string[] = [];
    articles.forEach((a) => {
      if (a.group && !out.includes(a.group)) out.push(a.group);
    });
    return out;
  }, [articles]);

  const authorsList = useMemo(() => {
    const out: string[] = [];
    articles.forEach((a) => {
      if (a.author && !out.includes(a.author)) out.push(a.author);
    });
    return out;
  }, [articles]);

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return articles.filter((a) => {
      if (selectedGroup !== 'ALL' && a.group !== selectedGroup) return false;
      if (selectedAuthor !== 'ALL' && a.author !== selectedAuthor) return false;
      if (kw) {
        const hay = [a.title, a.author, a.group, a.source, a.summary, a.tags.join(' '), a.content.slice(0, 600)]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [articles, selectedGroup, selectedAuthor, keyword]);

  const groupedNav = useMemo(() => {
    const map = new Map<string, UnifiedArticle[]>();
    filtered.forEach((a) => {
      const key = a.group || '目录';
      const arr = map.get(key) || [];
      arr.push(a);
      map.set(key, arr);
    });
    return Array.from(map.entries()).map(([label, items]) => ({ label, items }));
  }, [filtered]);

  useEffect(() => {
    if (itemParam) setSelectedId(itemParam);
  }, [itemParam]);

  const activeArticle = useMemo(() => {
    const hit = filtered.find((a) => a.id === selectedId);
    return hit || filtered[0] || null;
  }, [filtered, selectedId]);

  const activeIdx = activeArticle ? filtered.findIndex((a) => a.id === activeArticle.id) : -1;
  const prevArticle = activeIdx > 0 ? filtered[activeIdx - 1] : null;
  const nextArticle = activeIdx >= 0 && activeIdx < filtered.length - 1 ? filtered[activeIdx + 1] : null;

  // Lazy-load static article body when selected
  useEffect(() => {
    if (!activeArticle || !activeArticle.isStatic || !activeArticle.rawStatic) return;
    if (activeArticle.content || !activeArticle.rawStatic.file) return;
    let alive = true;
    void loadStaticAnthologyItemBody(pack, activeArticle.rawStatic)
      .then((text) => {
        if (!alive) return;
        setStaticBodyMap((prev) => ({ ...prev, [activeArticle.id]: text }));
      })
      .catch(() => {
        if (alive) pushToast('加载静态文章正文失败', 'err');
      });
    return () => {
      alive = false;
    };
  }, [activeArticle, pack, pushToast]);

  // Sync NoteContext to active article
  useEffect(() => {
    if (isCreatingArticle) {
      setNoteContext(null);
      return;
    }
    if (!activeArticle) {
      setNoteContext({
        docKey: isCloud ? `pack/${pack.id}` : `${pack.slug}/overview`,
        title: pack.title,
        topic: pack.slug,
        topicTitle: pack.title,
        author: pack.defaultAuthor || '',
        url: `/kb/${encodeURIComponent(pack.id)}`
      });
      return;
    }
    setNoteContext({
      docKey: activeArticle.docKey,
      title: activeArticle.title,
      topic: pack.slug,
      topicTitle: pack.title,
      author: activeArticle.author,
      url: `/kb/${encodeURIComponent(pack.id)}?item=${encodeURIComponent(activeArticle.id)}`
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeArticle?.id, activeArticle?.title, isCreatingArticle, pack.id, pack.slug, pack.title, setNoteContext]);

  const rendered = useMemo(
    () =>
      parseMarkdown(isEditing ? editContent : activeArticle?.content || '', {
        resolveWikiLink: (target) => {
          const hit = linkRegistry.resolve(target);
          return hit ? { href: hit.url, title: hit.subtitle } : null;
        }
      }),
    [isEditing, editContent, activeArticle?.content, linkRegistry]
  );

  const openNewArticleEditor = () => {
    setIsCreatingArticle(true);
    setIsEditing(true);
    setConfirmDelArticle(false);
    setEditTitle('');
    setEditAuthor(pack.defaultAuthor || '');
    setEditGroup(selectedGroup !== 'ALL' ? selectedGroup : '');
    setEditSource('');
    setEditOrder(String(articles.length + 1));
    setEditTags('');
    setEditSummary('');
    setEditContent('');
    setDirty(false);
  };

  const openEditArticle = (art: UnifiedArticle) => {
    if (!isCloud) return;
    setIsCreatingArticle(false);
    setIsEditing(true);
    setConfirmDelArticle(false);
    setEditTitle(art.title);
    setEditAuthor(art.author);
    setEditGroup(art.group === '默认章节' ? '' : art.group);
    setEditSource(art.source);
    setEditOrder(String(art.order));
    setEditTags(art.tags.join(' '));
    setEditSummary(art.summary);
    setEditContent(art.content);
    setDirty(false);
  };

  const handleSaveArticle = async () => {
    if (!isCloud || saving) return;
    setSaving(true);
    try {
      const payload: SaveDocInput = {
        collectionId: pack.id,
        title: editTitle.trim() || '未命名文章',
        category: pack.category,
        author: editAuthor.trim(),
        group: editGroup.trim(),
        source: editSource.trim(),
        order: clampOrder(editOrder, articles.length + 1),
        summary: editSummary.trim(),
        tags: parseTags(editTags),
        content: editContent
      };
      if (isCreatingArticle) {
        const created = await createDoc(payload);
        setIsCreatingArticle(false);
        setIsEditing(false);
        setDirty(false);
        setSelectedId(created.id);
        navigate(`/kb/${pack.id}?item=${encodeURIComponent(created.id)}`, true);
        pushToast(`已添加《${created.title}》`, 'ok');
      } else if (activeArticle) {
        await updateDocItem(activeArticle.id, payload);
        setIsEditing(false);
        setDirty(false);
        pushToast('文章已保存', 'ok');
      }
    } catch (err) {
      pushToast('保存失败：' + formatUiError(err), 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteArticle = async () => {
    if (!isCloud || !activeArticle || saving) return;
    if (!confirmDelArticle) {
      setConfirmDelArticle(true);
      return;
    }
    setSaving(true);
    try {
      await deleteDocItem(activeArticle.id);
      setConfirmDelArticle(false);
      setIsEditing(false);
      pushToast(`已删除《${activeArticle.title}》`, 'info');
    } catch (err) {
      pushToast('删除失败：' + formatUiError(err), 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleBatchImportMd = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!isCloud || !files || files.length === 0) return;
    setImporting(true);
    try {
      const sorted = Array.from(files)
        .filter((f) => /\.(md|markdown|txt)$/i.test(f.name))
        .sort((a, b) => {
          const pa = (a as File & { webkitRelativePath?: string }).webkitRelativePath || a.name;
          const pb = (b as File & { webkitRelativePath?: string }).webkitRelativePath || b.name;
          return pa.localeCompare(pb, 'zh-CN');
        });

      const inputs: SaveDocInput[] = [];
      for (let i = 0; i < sorted.length; i++) {
        const f = sorted[i];
        const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
        const segs = rel.split('/').filter(Boolean);
        const inferredGroup = segs.length >= 3 ? segs.slice(1, -1).join(' / ') : '';
        const parsed = parseFrontmatterMarkdown(await f.text(), f.name.replace(/\.(md|markdown|txt)$/i, ''), {
          author: pack.defaultAuthor || '',
          group: inferredGroup,
          category: pack.category,
          order: articles.length + i + 1
        });
        inputs.push({
          collectionId: pack.id,
          title: parsed.title,
          category: pack.category,
          author: parsed.author,
          group: parsed.group,
          source: parsed.source,
          summary: parsed.summary,
          tags: parsed.tags,
          order: parsed.order,
          content: parsed.content
        });
      }
      if (inputs.length === 0) {
        pushToast('未找到 .md / .markdown / .txt 文件', 'info');
        return;
      }
      const created = await batchCreateDocs(inputs);
      if (created[0]) setSelectedId(created[0].id);
      pushToast(`已批量导入 ${created.length} 篇文章`, 'ok');
    } catch (err) {
      pushToast('导入失败：' + formatUiError(err), 'err');
    } finally {
      setImporting(false);
      e.target.value = '';
    }
  };

  const handleBatchImportJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!isCloud || !file) return;
    setImporting(true);
    try {
      const raw = JSON.parse(await file.text()) as unknown;
      const arr = Array.isArray(raw)
        ? raw
        : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
          ? (raw as { items: unknown[] }).items
          : [];
      if (arr.length === 0) throw new Error('JSON 中未找到文章数组');
      const inputs: SaveDocInput[] = arr.map((entry, idx) => {
        const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
        return {
          collectionId: pack.id,
          title: String(obj.title || `第 ${idx + 1} 篇`).trim().slice(0, 200),
          category: pack.category,
          author: String(obj.author || pack.defaultAuthor || '').trim().slice(0, 160),
          group: String(obj.group || obj.chapter || '').trim().slice(0, 100),
          source: String(obj.source || '').trim().slice(0, 200),
          summary: String(obj.summary || '').trim().slice(0, 400),
          tags: parseTags(Array.isArray(obj.tags) ? obj.tags.map(String) : String(obj.tags || '')),
          order: clampOrder(obj.order, articles.length + idx + 1),
          content: String(obj.content || obj.body || '').replace(/\r\n/g, '\n').slice(0, 150000)
        };
      });
      const created = await batchCreateDocs(inputs);
      if (created[0]) setSelectedId(created[0].id);
      pushToast(`已从 JSON 导入 ${created.length} 篇文章`, 'ok');
    } catch (err) {
      pushToast('JSON 导入失败：' + formatUiError(err), 'err');
    } finally {
      setImporting(false);
    }
  };

  const exportAllMarkdown = () => {
    if (articles.length === 0) {
      pushToast('当前文集暂无文章', 'info');
      return;
    }
    const chunks = [`# ${pack.title}`, ''];
    if (pack.summary) chunks.push(pack.summary, '');
    articles.forEach((a) => {
      chunks.push(`## ${a.title}`);
      if (a.author) chunks.push(`- 作者：${a.author}`);
      if (a.group) chunks.push(`- 分组：${a.group}`);
      if (a.source) chunks.push(`- 出处：${a.source}`);
      if (a.tags.length) chunks.push(`- 标签：${a.tags.map((t) => '#' + t).join(' ')}`);
      chunks.push('', a.content, '', '---', '');
    });
    downloadMarkdownFile(`${pack.title}.md`, chunks.join('\n'));
    pushToast(`已导出 ${articles.length} 篇文章`, 'ok');
  };

  const insertWikiToken = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setEditContent((prev) => (prev ? `${prev} ${token}` : token));
      setDirty(true);
      return;
    }
    const start = el.selectionStart ?? editContent.length;
    const end = el.selectionEnd ?? start;
    const next = editContent.slice(0, start) + token + editContent.slice(end);
    setEditContent(next);
    setDirty(true);
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 10);
  };

  const handleArticleClick = (e: MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    const spaLink = target?.closest('a[data-spa-href]') as HTMLAnchorElement | null;
    if (spaLink) {
      e.preventDefault();
      const href = spaLink.getAttribute('data-spa-href');
      if (href) navigate(href);
      return;
    }
    const missing = target?.closest('[data-wiki-missing]') as HTMLElement | null;
    if (missing) {
      e.preventDefault();
      setCommandOpen(true);
    }
  };

  const openCollectionSettings = () => {
    if (!collectionObj) return;
    setColTitle(collectionObj.title);
    setColCat(collectionObj.category);
    setColAuthor(collectionObj.defaultAuthor);
    setColSummary(collectionObj.summary);
    setColTags(collectionObj.tags.join(' '));
    setConfirmDeleteMode('none');
    setSettingsOpen(true);
  };

  const saveCollectionSettings = async () => {
    if (!collectionObj) return;
    try {
      await updateCollection(collectionObj.id, {
        title: colTitle.trim() || collectionObj.title,
        category: colCat.trim() || '文集',
        defaultAuthor: colAuthor.trim(),
        summary: colSummary.trim(),
        tags: parseTags(colTags)
      });
      setSettingsOpen(false);
      pushToast('知识库信息已更新', 'ok');
    } catch (err) {
      pushToast('更新失败：' + formatUiError(err), 'err');
    }
  };

  const handleDeleteCollection = async (deleteArticles: boolean) => {
    if (!collectionObj) return;
    try {
      await deleteCollection(collectionObj.id, deleteArticles);
      setSettingsOpen(false);
      pushToast(
        deleteArticles
          ? `已删除《${collectionObj.title}》及其全部文章`
          : `已解散《${collectionObj.title}》，文章已保留为独立笔记`,
        'info'
      );
      navigate('/');
    } catch (err) {
      pushToast('删除失败：' + formatUiError(err), 'err');
    }
  };

  if (staticLoading) {
    return <div className="state-center">正在加载文集《{pack.title}》…</div>;
  }

  if (staticError) {
    return (
      <main className="page-main">
        <div className="empty-box">{staticError}</div>
      </main>
    );
  }

  const activeNote = activeArticle ? notesMap[activeArticle.docKey] : undefined;

  return (
    <div
      className="anthology-shell"
      onKeyDown={(e) => {
        if (isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void handleSaveArticle();
        }
      }}
    >
      <div className="doc-toolbar">
        <div className="doc-toolbar-left">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← 返回书架
          </button>
          <span className={`badge ${isCloud ? 'badge-cloud' : 'badge-app'}`}>
            {isCloud ? '云端文集' : '静态文集'}
          </span>
          <strong style={{ fontSize: 14 }}>{pack.title}</strong>
          <span className="embed-child-title">
            · {articles.length} 篇
            {authorsList.length > 1 ? ` · ${authorsList.length} 位作者` : ''}
          </span>
        </div>

        <div className="doc-toolbar-right">
          {isCloud && (
            <>
              <input
                ref={folderRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => void handleBatchImportMd(e)}
                {...DIR_INPUT_ATTRS}
              />
              <input
                ref={mdFilesRef}
                type="file"
                multiple
                accept=".md,.markdown,.txt,text/markdown,text/plain"
                style={{ display: 'none' }}
                onChange={(e) => void handleBatchImportMd(e)}
              />
              <input
                ref={jsonFileRef}
                type="file"
                accept=".json,application/json"
                style={{ display: 'none' }}
                onChange={(e) => void handleBatchImportJson(e)}
              />
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                disabled={importing}
                onClick={() => folderRef.current?.click()}
              >
                {importing ? '导入中…' : '导入文件夹'}
              </button>
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                disabled={importing}
                onClick={() => mdFilesRef.current?.click()}
              >
                导入 .md
              </button>
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                disabled={importing}
                onClick={() => jsonFileRef.current?.click()}
              >
                导入 JSON
              </button>
              <button type="button" className="hub-btn hub-btn-sm" onClick={openCollectionSettings}>
                设置
              </button>
              <button
                type="button"
                className="hub-btn hub-btn-primary hub-btn-sm"
                onClick={openNewArticleEditor}
              >
                + 新建文章
              </button>
            </>
          )}
          <button type="button" className="hub-btn hub-btn-sm" onClick={exportAllMarkdown}>
            导出整集
          </button>
          <button
            type="button"
            className="hub-btn hub-btn-sm mobile-only-ctrl"
            aria-expanded={mobileListOpen}
            onClick={() => setMobileListOpen((v) => !v)}
          >
            {mobileListOpen ? '收起目录 ▴' : `目录 (${articles.length}) ▾`}
          </button>
        </div>
      </div>

      <div className="anthology-body">
        <aside className={`anthology-sidebar${mobileListOpen ? ' mobile-open' : ''}`} aria-label="文集目录">
          <div className="anthology-filter">
            <input
              type="search"
              className="text-input"
              placeholder="筛选篇名、作者、出处或正文…"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
            />
            {(groupsList.length > 1 || authorsList.length > 1) && (
              <div className="anthology-selects">
                {groupsList.length > 1 && (
                  <select
                    className="select-input"
                    aria-label="按分组筛选"
                    value={selectedGroup}
                    onChange={(e) => setSelectedGroup(e.target.value)}
                  >
                    <option value="ALL">全部分组</option>
                    {groupsList.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                )}
                {authorsList.length > 1 && (
                  <select
                    className="select-input"
                    aria-label="按作者筛选"
                    value={selectedAuthor}
                    onChange={(e) => setSelectedAuthor(e.target.value)}
                  >
                    <option value="ALL">全部作者</option>
                    {authorsList.map((a) => (
                      <option key={a} value={a}>
                        {a}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          <div className="anthology-list">
            {groupedNav.length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', fontSize: 13, color: 'var(--text-muted)' }}>
                {articles.length === 0
                  ? '文集还是空的，点击「+ 新建文章」或「导入文件夹」开始添加。'
                  : '没有匹配的篇目'}
              </div>
            ) : (
              groupedNav.map((grp) => (
                <div key={grp.label}>
                  <div className="nav-group-head">
                    <span>{grp.label}</span>
                    <span>{grp.items.length}</span>
                  </div>
                  {grp.items.map((art) => {
                    const active = !isCreatingArticle && activeArticle?.id === art.id;
                    const hasNote = Boolean(notesMap[art.docKey]);
                    return (
                      <button
                        key={art.id}
                        type="button"
                        className={`lesson-item${active ? ' active' : ''}`}
                        onClick={() => {
                          setIsEditing(false);
                          setIsCreatingArticle(false);
                          setConfirmDelArticle(false);
                          setSelectedId(art.id);
                          setMobileListOpen(false);
                          navigate(`/kb/${pack.id}?item=${encodeURIComponent(art.id)}`, true);
                        }}
                      >
                        <span className="lesson-item-main">
                          <span className="lesson-item-title-row">
                            <span className="lesson-item-title">{art.title}</span>
                            {hasNote && <span className="lesson-note-dot" title="已写感悟" />}
                          </span>
                          {(art.author || art.source) && (
                            <div className="lesson-item-author">
                              {[art.author, art.source].filter(Boolean).join(' · ')}
                            </div>
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))
            )}
          </div>
        </aside>

        <main className="anthology-stage">
          {isEditing && isCloud ? (
            <div className="editor-shell">
              <div className="editor-meta">
                <div className="anthology-edit-top">
                  <input
                    type="text"
                    className="editor-title-input"
                    placeholder="输入文章标题…"
                    value={editTitle}
                    maxLength={200}
                    onChange={(e) => {
                      setEditTitle(e.target.value);
                      setDirty(true);
                    }}
                  />
                  <div style={{ display: 'flex', gap: 6, flexShrink: 0 }}>
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      onClick={() => setLinkPickerOpen(true)}
                    >
                      [[ 插入引用
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      onClick={() => {
                        setIsEditing(false);
                        setIsCreatingArticle(false);
                        setDirty(false);
                      }}
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn-primary hub-btn-sm"
                      disabled={saving}
                      onClick={() => void handleSaveArticle()}
                    >
                      {saving ? '保存中…' : isCreatingArticle ? '创建文章' : '保存修改'}
                    </button>
                  </div>
                </div>
                <div className="editor-meta-grid-4">
                  <input
                    type="text"
                    className="text-input"
                    placeholder="作者（如：鲁迅）"
                    value={editAuthor}
                    maxLength={160}
                    onChange={(e) => {
                      setEditAuthor(e.target.value);
                      setDirty(true);
                    }}
                  />
                  <input
                    type="text"
                    className="text-input"
                    placeholder="分组 / 章节（可选）"
                    value={editGroup}
                    maxLength={100}
                    onChange={(e) => {
                      setEditGroup(e.target.value);
                      setDirty(true);
                    }}
                  />
                  <input
                    type="text"
                    className="text-input"
                    placeholder="出处 / 年代（可选）"
                    value={editSource}
                    maxLength={200}
                    onChange={(e) => {
                      setEditSource(e.target.value);
                      setDirty(true);
                    }}
                  />
                  <input
                    type="number"
                    className="text-input"
                    placeholder="排序"
                    min={0}
                    max={100000}
                    value={editOrder}
                    onChange={(e) => {
                      setEditOrder(e.target.value);
                      setDirty(true);
                    }}
                  />
                </div>
                <div className="editor-meta-grid">
                  <input
                    type="text"
                    className="text-input"
                    placeholder="标签（空格或逗号分隔）"
                    value={editTags}
                    onChange={(e) => {
                      setEditTags(e.target.value);
                      setDirty(true);
                    }}
                  />
                  <input
                    type="text"
                    className="text-input"
                    placeholder="可选简介（留空自动提取）"
                    value={editSummary}
                    maxLength={400}
                    onChange={(e) => {
                      setEditSummary(e.target.value);
                      setDirty(true);
                    }}
                  />
                  <span className={`doc-status${dirty ? ' warn' : ' ok'}`} style={{ alignSelf: 'center' }}>
                    {countWords(editContent)} 字 {dirty ? '· 未保存（Ctrl+S）' : ''}
                  </span>
                </div>
              </div>

              <div className="editor-mode-tabs">
                <button
                  type="button"
                  className={`pill${mobileTab === 'write' ? ' active' : ''}`}
                  onClick={() => setMobileTab('write')}
                >
                  编辑
                </button>
                <button
                  type="button"
                  className={`pill${mobileTab === 'preview' ? ' active' : ''}`}
                  onClick={() => setMobileTab('preview')}
                >
                  预览
                </button>
              </div>

              <div className={`editor-panes mode-${mobileTab}`}>
                <textarea
                  ref={textareaRef}
                  className="editor-textarea"
                  placeholder="支持标准 Markdown 与 [[双向引用]]，按 Ctrl+S 保存…"
                  value={editContent}
                  onChange={(e) => {
                    setEditContent(e.target.value);
                    setDirty(true);
                  }}
                />
                <div className="editor-preview">
                  <div className="editor-preview-label">实时预览</div>
                  <article
                    className="md-body"
                    onClick={handleArticleClick}
                    dangerouslySetInnerHTML={{
                      __html: rendered.html || '<p style="color:var(--text-muted)">预览区域会随输入实时更新…</p>'
                    }}
                  />
                </div>
              </div>
            </div>
          ) : !activeArticle ? (
            <div className="state-center">
              <div className="empty-box" style={{ maxWidth: 460 }}>
                <p>
                  {articles.length === 0
                    ? isCloud
                      ? `《${pack.title}》还没有收录文章。你可以直接新建单篇，或一次性导入整个 Markdown 文件夹。`
                      : `《${pack.title}》暂无可显示的文章。`
                    : '未找到符合当前筛选条件的文章。'}
                </p>
                {isCloud && articles.length === 0 && (
                  <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 12, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      onClick={() => folderRef.current?.click()}
                    >
                      批量导入文件夹
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn-primary hub-btn-sm"
                      onClick={openNewArticleEditor}
                    >
                      + 新建第一篇
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="article-scroll">
              <div className="article-wrap">
                <header className="doc-meta-header">
                  <div className="anthology-article-top">
                    <div className="badges">
                      <span className="badge badge-cat">{activeArticle.group}</span>
                      {activeArticle.author && <span className="badge badge-star">{activeArticle.author}</span>}
                      {activeArticle.source && <span className="badge badge-markdown">{activeArticle.source}</span>}
                    </div>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="hub-btn hub-btn-sm"
                        onClick={() => setDrawerOpen(true)}
                      >
                        {activeNote ? '查看/编辑感悟' : '写感悟'}
                      </button>
                      <button
                        type="button"
                        className="hub-btn hub-btn-sm"
                        onClick={() => downloadMarkdownFile(activeArticle.title, activeArticle.content)}
                      >
                        导出 .md
                      </button>
                      {isCloud && (
                        <>
                          <button
                            type="button"
                            className="hub-btn hub-btn-sm"
                            onClick={() => openEditArticle(activeArticle)}
                          >
                            编辑
                          </button>
                          <button
                            type="button"
                            className="hub-btn hub-btn-danger hub-btn-sm"
                            disabled={saving}
                            onClick={() => void handleDeleteArticle()}
                          >
                            {confirmDelArticle ? '确认删除？' : '删除'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                  <h1>{activeArticle.title}</h1>
                  <div className="doc-meta-sub">
                    <span>{countWords(activeArticle.content)} 字</span>
                    {activeArticle.updated && <span>更新：{activeArticle.updated}</span>}
                    {activeArticle.tags.map((t) => (
                      <span key={t}>#{t}</span>
                    ))}
                  </div>
                  {activeArticle.summary && (
                    <p className="doc-summary-quote">{activeArticle.summary}</p>
                  )}
                </header>

                <article
                  className="md-body"
                  onClick={handleArticleClick}
                  dangerouslySetInnerHTML={{
                    __html:
                      rendered.html ||
                      '<p style="color:var(--text-muted)">正文为空。</p>'
                  }}
                />

                <nav className="article-pager" aria-label="篇目切换">
                  <button
                    type="button"
                    className="hub-btn hub-btn-sm"
                    disabled={!prevArticle}
                    onClick={() => {
                      if (!prevArticle) return;
                      setSelectedId(prevArticle.id);
                      navigate(`/kb/${pack.id}?item=${encodeURIComponent(prevArticle.id)}`, true);
                    }}
                  >
                    {prevArticle ? `← ${prevArticle.title}` : '← 已是第一篇'}
                  </button>
                  <button
                    type="button"
                    className="hub-btn hub-btn-sm"
                    disabled={!nextArticle}
                    onClick={() => {
                      if (!nextArticle) return;
                      setSelectedId(nextArticle.id);
                      navigate(`/kb/${pack.id}?item=${encodeURIComponent(nextArticle.id)}`, true);
                    }}
                  >
                    {nextArticle ? `${nextArticle.title} →` : '已是最后一篇 →'}
                  </button>
                </nav>

                <BacklinksPanel
                  docKey={activeArticle.docKey}
                  title={activeArticle.title}
                  bodyText={activeArticle.content}
                  navigate={navigate}
                />
              </div>
            </div>
          )}
        </main>
      </div>

      <WikiLinkPickerModal
        open={linkPickerOpen}
        onClose={() => setLinkPickerOpen(false)}
        onPick={(token) => insertWikiToken(token)}
      />

      {settingsOpen && collectionObj && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="知识库设置"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOpen(false);
          }}
        >
          <div className="modal-card modal-card-wide">
            <div className="modal-head">
              <h2>知识库设置</h2>
              <button type="button" className="snw-close" onClick={() => setSettingsOpen(false)}>
                ×
              </button>
            </div>
            <div className="form-grid">
              <div className="field-row">
                <label>知识库名称</label>
                <input
                  type="text"
                  className="text-input"
                  maxLength={120}
                  value={colTitle}
                  onChange={(e) => setColTitle(e.target.value)}
                />
              </div>
              <div className="field-row-2">
                <div className="field-row">
                  <label>书架分类</label>
                  <input
                    type="text"
                    className="text-input"
                    maxLength={60}
                    value={colCat}
                    onChange={(e) => setColCat(e.target.value)}
                  />
                </div>
                <div className="field-row">
                  <label>默认作者</label>
                  <input
                    type="text"
                    className="text-input"
                    maxLength={120}
                    value={colAuthor}
                    onChange={(e) => setColAuthor(e.target.value)}
                  />
                </div>
              </div>
              <div className="field-row">
                <label>简介</label>
                <input
                  type="text"
                  className="text-input"
                  maxLength={400}
                  value={colSummary}
                  onChange={(e) => setColSummary(e.target.value)}
                />
              </div>
              <div className="field-row">
                <label>标签</label>
                <input
                  type="text"
                  className="text-input"
                  value={colTags}
                  onChange={(e) => setColTags(e.target.value)}
                />
              </div>
            </div>

            {confirmDeleteMode === 'choose' ? (
              <div className="danger-zone">
                <p>删除《{collectionObj.title}》时，其中的 {articles.length} 篇文章如何处理？</p>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="hub-btn hub-btn-sm"
                    onClick={() => void handleDeleteCollection(false)}
                  >
                    仅删除合集，保留为独立笔记
                  </button>
                  <button
                    type="button"
                    className="hub-btn hub-btn-danger hub-btn-sm"
                    onClick={() => void handleDeleteCollection(true)}
                  >
                    连同全部文章一起删除
                  </button>
                  <button
                    type="button"
                    className="hub-btn hub-btn-sm"
                    onClick={() => setConfirmDeleteMode('none')}
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <div className="modal-actions" style={{ justifyContent: 'space-between' }}>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    className="hub-btn hub-btn-sm"
                    onClick={() => {
                      const nextStatus = collectionObj.status === 'archived' ? 'active' : 'archived';
                      void updateCollection(collectionObj.id, { status: nextStatus }).then(() => {
                        setSettingsOpen(false);
                        pushToast(nextStatus === 'archived' ? '已归档知识库' : '已恢复知识库', 'info');
                      });
                    }}
                  >
                    {collectionObj.status === 'archived' ? '取消归档' : '归档合集'}
                  </button>
                  <button
                    type="button"
                    className="hub-btn hub-btn-danger hub-btn-sm"
                    onClick={() => setConfirmDeleteMode('choose')}
                  >
                    删除知识库
                  </button>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="button" className="hub-btn hub-btn-sm" onClick={() => setSettingsOpen(false)}>
                    取消
                  </button>
                  <button
                    type="button"
                    className="hub-btn hub-btn-primary hub-btn-sm"
                    onClick={() => void saveCollectionSettings()}
                  >
                    保存设置
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
