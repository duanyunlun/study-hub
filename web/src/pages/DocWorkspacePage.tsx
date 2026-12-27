import { useEffect, useMemo, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import { countWords, downloadMarkdownFile, parseTags } from '../lib/helpers';
import { parseMarkdown } from '../lib/markdown';

interface DocWorkspacePageProps {
  docId: string | 'new';
  navigate: (to: string, replace?: boolean) => void;
}

const DEFAULT_CATEGORIES = ['个人笔记', '读书摘要', '技术与编程', '人文历史', '思考复盘'];

export function DocWorkspacePage({ docId, navigate }: DocWorkspacePageProps) {
  const {
    docsMap,
    createDoc,
    updateDocItem,
    deleteDocItem,
    recordRecentKey,
    setNoteContext,
    pushToast
  } = useKnowledge();

  const isNew = docId === 'new';
  const existingDoc = !isNew ? docsMap[docId] : undefined;

  const [isEditing, setIsEditing] = useState(isNew);
  const [mobileTab, setMobileTab] = useState<'write' | 'preview'>('write');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('个人笔记');
  const [summary, setSummary] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [content, setContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Sync form fields when switching docs
  useEffect(() => {
    setConfirmDelete(false);
    if (isNew) {
      setIsEditing(true);
      setTitle('');
      setCategory('个人笔记');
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
      setSummary(existingDoc.summary);
      setTagsInput(existingDoc.tags.join(' '));
      setContent(existingDoc.content);
      setDirty(false);
      document.title = `${existingDoc.title} · 个人知识库`;
      recordRecentKey(`doc:${existingDoc.id}`);
      setNoteContext({
        docKey: `kb/${existingDoc.id}`,
        title: existingDoc.title,
        topic: 'kb',
        topicTitle: existingDoc.category,
        url: `/docs/${existingDoc.id}`
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId, Boolean(existingDoc)]);

  const rendered = useMemo(
    () => parseMarkdown(isEditing ? content : existingDoc?.content || ''),
    [isEditing, content, existingDoc?.content]
  );

  const liveWords = useMemo(() => countWords(isEditing ? content : existingDoc?.content || ''), [isEditing, content, existingDoc?.content]);

  const handleSave = async () => {
    if (saving) return;
    const cleanTitle = title.trim() || '未命名笔记';
    const cleanCategory = category.trim() || '个人笔记';
    setSaving(true);
    try {
      if (isNew) {
        const created = await createDoc({
          title: cleanTitle,
          category: cleanCategory,
          summary: summary.trim(),
          tags: parseTags(tagsInput),
          content
        });
        setDirty(false);
        pushToast('笔记已创建并保存至云端', 'ok');
        navigate(`/docs/${created.id}`, true);
      } else if (existingDoc) {
        await updateDocItem(existingDoc.id, {
          title: cleanTitle,
          category: cleanCategory,
          summary: summary.trim(),
          tags: parseTags(tagsInput),
          content
        });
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
      navigate('/');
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
              {!isNew && (
                <button
                  type="button"
                  className="hub-btn hub-btn-sm"
                  onClick={() => {
                    if (existingDoc) {
                      setTitle(existingDoc.title);
                      setCategory(existingDoc.category);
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
              className="editor-textarea"
              placeholder="# 开始书写 Markdown 笔记…&#10;&#10;支持标题、表格、代码块、引用与列表。按 Ctrl+S 保存至云端。"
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
                  <span className="badge badge-cloud">云端笔记</span>
                  <span className="badge badge-cat">{existingDoc?.category}</span>
                  {existingDoc?.status === 'archived' && <span className="badge badge-archived">已归档</span>}
                </div>
                <h1>{existingDoc?.title}</h1>
                <div className="doc-meta-sub">
                  <span>创建：{existingDoc?.createdAtDisplay}</span>
                  <span>更新：{existingDoc?.updatedAtDisplay}</span>
                  <span>{existingDoc?.wordCount} 字</span>
                </div>
                {existingDoc?.summary && (
                  <p className="doc-summary-quote">{existingDoc.summary}</p>
                )}
              </header>

              <article
                className="md-body"
                dangerouslySetInnerHTML={{
                  __html: rendered.html || '<p style="color:var(--text-muted)">正文为空，点击右上角「编辑正文」开始编写。</p>'
                }}
              />
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
