import { useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { BacklinksPanel } from '../components/BacklinksPanel';
import { WikiLinkPickerModal } from '../components/WikiLinkPickerModal';
import { useKnowledge } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import { clampOrder, countWords, downloadMarkdownFile, parseTags } from '../lib/helpers';
import { parseMarkdown } from '../lib/markdown';

interface DocWorkspacePageProps {
  docId: string | 'new';
  navigate: (to: string, replace?: boolean) => void;
}

const DEFAULT_CATEGORIES = ['个人笔记', '读书摘要', '技术与编程', '人文历史', '思考复盘'];

export function DocWorkspacePage({ docId, navigate }: DocWorkspacePageProps) {
  const {
    docsMap,
    collectionsList,
    collectionsMap,
    linkRegistry,
    createDoc,
    updateDocItem,
    deleteDocItem,
    recordRecentKey,
    setNoteContext,
    setCommandOpen,
    pushToast
  } = useKnowledge();

  const isNew = docId === 'new';
  const existingDoc = !isNew ? docsMap[docId] : undefined;
  const parentCollection = existingDoc?.collectionId
    ? collectionsMap[existingDoc.collectionId]
    : undefined;

  const [isEditing, setIsEditing] = useState(isNew);
  const [mobileTab, setMobileTab] = useState<'write' | 'preview'>('write');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('个人笔记');
  const [collectionId, setCollectionId] = useState('');
  const [author, setAuthor] = useState('');
  const [group, setGroup] = useState('');
  const [source, setSource] = useState('');
  const [order, setOrder] = useState('0');
  const [summary, setSummary] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [content, setContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setConfirmDelete(false);
    if (isNew) {
      setIsEditing(true);
      setTitle('');
      setCategory('个人笔记');
      setCollectionId('');
      setAuthor('');
      setGroup('');
      setSource('');
      setOrder('0');
      setSummary('');
      setTagsInput('');
      setContent('');
      setDirty(false);
      document.title = '新建笔记 · 个人知识库';
      setNoteContext(null);
      return;
    }

    if (existingDoc) {
      setIsEditing(false);
      setTitle(existingDoc.title);
      setCategory(existingDoc.category);
      setCollectionId(existingDoc.collectionId || '');
      setAuthor(existingDoc.author || '');
      setGroup(existingDoc.group || '');
      setSource(existingDoc.source || '');
      setOrder(String(existingDoc.order ?? 0));
      setSummary(existingDoc.summary);
      setTagsInput(existingDoc.tags.join(' '));
      setContent(existingDoc.content);
      setDirty(false);
      document.title = `${existingDoc.title} · 个人知识库`;
      recordRecentKey(`doc:${existingDoc.id}`);
      const col = existingDoc.collectionId ? collectionsMap[existingDoc.collectionId] : undefined;
      setNoteContext({
        docKey: `kb/${existingDoc.id}`,
        title: existingDoc.title,
        topic: col ? col.id : 'kb',
        topicTitle: col ? col.title : existingDoc.category,
        author: existingDoc.author || '',
        url: col ? `/kb/${col.id}?item=${encodeURIComponent(existingDoc.id)}` : `/docs/${existingDoc.id}`
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, Boolean(existingDoc)]);

  const rendered = useMemo(
    () =>
      parseMarkdown(isEditing ? content : existingDoc?.content || '', {
        resolveWikiLink: (target) => {
          const hit = linkRegistry.resolve(target);
          return hit ? { href: hit.url, title: hit.subtitle } : null;
        }
      }),
    [isEditing, content, existingDoc?.content, linkRegistry]
  );

  const liveWords = useMemo(
    () => countWords(isEditing ? content : existingDoc?.content || ''),
    [isEditing, content, existingDoc?.content]
  );

  const insertWikiToken = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setContent((prev) => (prev ? `${prev} ${token}` : token));
      setDirty(true);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? start;
    const next = content.slice(0, start) + token + content.slice(end);
    setContent(next);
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

  const handleSave = async () => {
    if (saving) return;
    const cleanTitle = title.trim() || '未命名笔记';
    const cleanCategory = category.trim() || '个人笔记';
    setSaving(true);
    try {
      const common = {
        collectionId,
        title: cleanTitle,
        category: cleanCategory,
        author: author.trim(),
        group: group.trim(),
        source: source.trim(),
        order: clampOrder(order, 0),
        summary: summary.trim(),
        tags: parseTags(tagsInput),
        content
      };
      if (isNew) {
        const created = await createDoc(common);
        setDirty(false);
        pushToast('笔记已创建并保存至云端', 'ok');
        if (created.collectionId) {
          navigate(`/kb/${created.collectionId}?item=${encodeURIComponent(created.id)}`, true);
        } else {
          navigate(`/docs/${created.id}`, true);
        }
      } else if (existingDoc) {
        await updateDocItem(existingDoc.id, common);
        setDirty(false);
        setIsEditing(false);
        pushToast('已保存修改', 'ok');
      }
    } catch (err) {
      pushToast('保存失败：' + formatUiError(err), 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!existingDoc || saving) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    try {
      await deleteDocItem(existingDoc.id);
      pushToast('笔记已删除', 'info');
      navigate(parentCollection ? `/kb/${parentCollection.id}` : '/');
    } catch (err) {
      pushToast('删除失败：' + formatUiError(err), 'err');
      setSaving(false);
    }
  };

  if (!isNew && !existingDoc) {
    return (
      <main className="page-main">
        <div className="empty-box">
          <p>未找到这篇笔记（可能尚未同步完成或已被删除）。</p>
          <button type="button" className="hub-btn hub-btn-primary hub-btn-sm" onClick={() => navigate('/')}>
            返回书架
          </button>
        </div>
      </main>
    );
  }

  return (
    <div
      style={{ flex: 1, display: 'flex', flexDirection: 'column' }}
      onKeyDown={(e) => {
        if (isEditing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
          e.preventDefault();
          void handleSave();
        }
      }}
    >
      <div className="doc-toolbar">
        <div className="doc-toolbar-left">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← 返回书架
          </button>
          {parentCollection && (
            <button
              type="button"
              className="back-link"
              onClick={() => navigate(`/kb/${parentCollection.id}?item=${encodeURIComponent(existingDoc!.id)}`)}
            >
              / 《{parentCollection.title}》
            </button>
          )}
          <span className={`doc-status${dirty ? ' warn' : ' ok'}`}>
            {saving
              ? '正在保存…'
              : dirty
                ? '未保存（Ctrl+S）'
                : existingDoc
                  ? `${liveWords} 字 · 更新于 ${existingDoc.updatedAtDisplay}`
                  : `${liveWords} 字 · 新建草稿`}
          </span>
        </div>

        <div className="doc-toolbar-right">
          {!isEditing && existingDoc && (
            <>
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                onClick={() => void updateDocItem(existingDoc.id, { pinned: !existingDoc.pinned })}
              >
                {existingDoc.pinned ? '★ 已置顶' : '☆ 置顶'}
              </button>
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                onClick={() => downloadMarkdownFile(existingDoc.title, existingDoc.content)}
              >
                导出 .md
              </button>
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                onClick={() => {
                  const nextStatus = existingDoc.status === 'archived' ? 'active' : 'archived';
                  void updateDocItem(existingDoc.id, { status: nextStatus }).then(() =>
                    pushToast(nextStatus === 'archived' ? '已归档' : '已恢复', 'info')
                  );
                }}
              >
                {existingDoc.status === 'archived' ? '恢复' : '归档'}
              </button>
              <button
                type="button"
                className="hub-btn hub-btn-danger hub-btn-sm"
                onClick={() => void handleDelete()}
              >
                {confirmDelete ? '确认删除？' : '删除'}
              </button>
              {confirmDelete && (
                <button type="button" className="hub-btn hub-btn-sm" onClick={() => setConfirmDelete(false)}>
                  取消
                </button>
              )}
              <button
                type="button"
                className="hub-btn hub-btn-primary hub-btn-sm"
                onClick={() => setIsEditing(true)}
              >
                编辑正文
              </button>
            </>
          )}

          {isEditing && (
            <>
              <button
                type="button"
                className="hub-btn hub-btn-sm"
                onClick={() => setLinkPickerOpen(true)}
              >
                [[ 插入引用
              </button>
              {!isNew && (
                <button
                  type="button"
                  className="hub-btn hub-btn-sm"
                  onClick={() => {
                    if (existingDoc) {
                      setTitle(existingDoc.title);
                      setCategory(existingDoc.category);
                      setCollectionId(existingDoc.collectionId || '');
                      setAuthor(existingDoc.author || '');
                      setGroup(existingDoc.group || '');
                      setSource(existingDoc.source || '');
                      setOrder(String(existingDoc.order ?? 0));
                      setSummary(existingDoc.summary);
                      setTagsInput(existingDoc.tags.join(' '));
                      setContent(existingDoc.content);
                    }
                    setDirty(false);
                    setIsEditing(false);
                  }}
                >
                  取消
                </button>
              )}
              <button
                type="button"
                className="hub-btn hub-btn-primary hub-btn-sm"
                disabled={saving}
                onClick={() => void handleSave()}
              >
                {isNew ? '创建并保存' : '保存修改'}
              </button>
            </>
          )}
        </div>
      </div>

      {isEditing ? (
        <div className="editor-shell">
          <div className="editor-meta">
            <input
              type="text"
              className="editor-title-input"
              placeholder="输入笔记标题…"
              value={title}
              maxLength={200}
              onChange={(e) => {
                setTitle(e.target.value);
                setDirty(true);
              }}
            />
            <div className="editor-meta-grid-4">
              <select
                className="select-input"
                aria-label="所属知识库"
                value={collectionId}
                onChange={(e) => {
                  setCollectionId(e.target.value);
                  setDirty(true);
                }}
              >
                <option value="">独立笔记（不归属文集）</option>
                {collectionsList.map((c) => (
                  <option key={c.id} value={c.id}>
                    文集：《{c.title}》
                  </option>
                ))}
              </select>
              <input
                type="text"
                className="text-input"
                placeholder="作者（可选）"
                value={author}
                maxLength={160}
                onChange={(e) => {
                  setAuthor(e.target.value);
                  setDirty(true);
                }}
              />
              <input
                type="text"
                className="text-input"
                placeholder="分组 / 章节（可选）"
                value={group}
                maxLength={100}
                onChange={(e) => {
                  setGroup(e.target.value);
                  setDirty(true);
                }}
              />
              <input
                type="text"
                className="text-input"
                placeholder="出处 / 年代（可选）"
                value={source}
                maxLength={200}
                onChange={(e) => {
                  setSource(e.target.value);
                  setDirty(true);
                }}
              />
            </div>
            <div className="editor-meta-grid">
              <input
                type="text"
                className="text-input"
                list="kb-category-options"
                placeholder="分类（如：个人笔记）"
                value={category}
                maxLength={60}
                onChange={(e) => {
                  setCategory(e.target.value);
                  setDirty(true);
                }}
              />
              <datalist id="kb-category-options">
                {DEFAULT_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
              <input
                type="text"
                className="text-input"
                placeholder="标签（空格或逗号分隔）"
                value={tagsInput}
                onChange={(e) => {
                  setTagsInput(e.target.value);
                  setDirty(true);
                }}
              />
              <input
                type="text"
                className="text-input"
                placeholder="可选简介（留空自动生成摘要）"
                value={summary}
                maxLength={400}
                onChange={(e) => {
                  setSummary(e.target.value);
                  setDirty(true);
                }}
              />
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
              placeholder="# 开始书写 Markdown 笔记…&#10;&#10;支持标题、表格、代码块、引用、列表以及 [[双向引用]]。按 Ctrl+S 保存至云端。"
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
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
      ) : (
        <div className="reader-layout">
          <aside className="toc-sidebar" aria-label="文档目录">
            <div className="toc-head">本页目录</div>
            {rendered.toc.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 8px' }}>暂无标题</div>
            ) : (
              rendered.toc.map((h) => (
                <a key={h.id} className={`toc-link toc-lvl-${h.level}`} href={`#${h.id}`}>
                  {h.text}
                </a>
              ))
            )}
          </aside>

          <main className="article-scroll">
            <div className="article-wrap">
              <header className="doc-meta-header">
                <div className="badges">
                  <span className="badge badge-cloud">{parentCollection ? `文集 · ${parentCollection.title}` : '单篇笔记'}</span>
                  <span className="badge badge-cat">{existingDoc?.category}</span>
                  {existingDoc?.author && <span className="badge badge-star">{existingDoc.author}</span>}
                  {existingDoc?.status === 'archived' && <span className="badge badge-archived">已归档</span>}
                </div>
                <h1>{existingDoc?.title}</h1>
                <div className="doc-meta-sub">
                  <span>创建：{existingDoc?.createdAtDisplay}</span>
                  <span>更新：{existingDoc?.updatedAtDisplay}</span>
                  <span>{existingDoc?.wordCount} 字</span>
                  {existingDoc?.source && <span>出处：{existingDoc.source}</span>}
                </div>
                {existingDoc?.summary && (
                  <p className="doc-summary-quote">{existingDoc.summary}</p>
                )}
              </header>

              <article
                className="md-body"
                onClick={handleArticleClick}
                dangerouslySetInnerHTML={{
                  __html: rendered.html || '<p style="color:var(--text-muted)">正文为空，点击右上角「编辑正文」开始编写。</p>'
                }}
              />

              {existingDoc && (
                <BacklinksPanel
                  docKey={`kb/${existingDoc.id}`}
                  title={existingDoc.title}
                  bodyText={existingDoc.content}
                  navigate={navigate}
                />
              )}
            </div>
          </main>
        </div>
      )}

      <WikiLinkPickerModal
        open={linkPickerOpen}
        onClose={() => setLinkPickerOpen(false)}
        onPick={(token) => insertWikiToken(token)}
      />
    </div>
  );
}
