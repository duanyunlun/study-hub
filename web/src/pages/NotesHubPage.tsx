import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { WikiLinkPickerModal } from '../components/WikiLinkPickerModal';
import { useKnowledge } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import { downloadMarkdownFile, parseTags, resolveInternalRoute } from '../lib/helpers';
import { parseMarkdown } from '../lib/markdown';
import type { NoteStatus, StudyNote } from '../lib/types';

interface NotesHubPageProps {
  navigate: (to: string) => void;
}

export function NotesHubPage({ navigate }: NotesHubPageProps) {
  const {
    notesList,
    linkRegistry,
    saveNote,
    deleteNote,
    setNoteContext,
    setCommandOpen,
    pushToast
  } = useKnowledge();

  const [currentTopic, setCurrentTopic] = useState('ALL');
  const [currentStatus, setCurrentStatus] = useState('ALL');
  const [activeTag, setActiveTag] = useState('');
  const [keyword, setKeyword] = useState('');

  const [editingKey, setEditingKey] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editTags, setEditTags] = useState('');
  const [editStatus, setEditStatus] = useState<NoteStatus>('');
  const [saving, setSaving] = useState(false);
  const [confirmDelKey, setConfirmDelKey] = useState('');
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);

  useEffect(() => {
    document.title = '我的感悟集 · 个人知识库';
    setNoteContext(null);
  }, [setNoteContext]);

  const topics = useMemo(() => {
    const out: string[] = [];
    notesList.forEach((n) => {
      const t = n.topicTitle || n.topic || '未分类';
      if (!out.includes(t)) out.push(t);
    });
    return out;
  }, [notesList]);

  const shown = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return notesList.filter((it) => {
      const tName = it.topicTitle || it.topic || '未分类';
      if (currentTopic !== 'ALL' && tName !== currentTopic) return false;
      if (currentStatus !== 'ALL' && it.status !== currentStatus) return false;
      if (activeTag && !it.tags.includes(activeTag)) return false;
      if (kw) {
        const hay = [it.title, it.author, it.body, it.excerpt, tName, it.tags.join(' ')]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(kw)) return false;
      }
      return true;
    });
  }, [notesList, currentTopic, currentStatus, activeTag, keyword]);

  const startEdit = (note: StudyNote) => {
    if (editingKey === note.docKey) {
      setEditingKey('');
      return;
    }
    setEditingKey(note.docKey);
    setEditBody(note.body);
    setEditTags(note.tags.join(' '));
    setEditStatus(note.status);
    setConfirmDelKey('');
  };

  const commitEdit = async (note: StudyNote) => {
    if (saving) return;
    setSaving(true);
    try {
      await saveNote({
        docKey: note.docKey,
        title: note.title,
        topic: note.topic,
        topicTitle: note.topicTitle,
        author: note.author,
        url: note.url,
        tags: parseTags(editTags),
        status: editStatus,
        body: editBody.trim()
      });
      setEditingKey('');
      pushToast('感悟已更新', 'ok');
    } catch (err) {
      pushToast('保存失败：' + formatUiError(err), 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (note: StudyNote) => {
    if (confirmDelKey !== note.docKey) {
      setConfirmDelKey(note.docKey);
      return;
    }
    setSaving(true);
    try {
      await deleteNote(note.docKey);
      setConfirmDelKey('');
      if (editingKey === note.docKey) setEditingKey('');
      pushToast(`已删除《${note.title}》的感悟`, 'info');
    } catch (err) {
      pushToast('删除失败：' + formatUiError(err), 'err');
    } finally {
      setSaving(false);
    }
  };

  const handleBodyClick = (e: MouseEvent<HTMLElement>) => {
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

  const exportAllMarkdown = () => {
    if (notesList.length === 0) {
      pushToast('当前没有可导出的感悟记录', 'info');
      return;
    }
    const chunks = ['# 我的学习感悟集', ''];
    notesList.forEach((it) => {
      chunks.push(`## ${it.title || it.docKey}`);
      chunks.push(`- 专题：${it.topicTitle || it.topic || ''}`);
      if (it.author) chunks.push(`- 作者：${it.author}`);
      if (it.status) chunks.push(`- 状态：${it.status}`);
      if (it.tags.length) chunks.push(`- 标签：${it.tags.map((t) => '#' + t).join(' ')}`);
      if (it.updatedAtDisplay) chunks.push(`- 更新：${it.updatedAtDisplay}`);
      chunks.push('');
      chunks.push(it.body || it.excerpt || '');
      chunks.push('');
      chunks.push('---');
      chunks.push('');
    });
    downloadMarkdownFile('我的学习感悟集.md', chunks.join('\n'));
    pushToast(`已导出 ${notesList.length} 条感悟`, 'ok');
  };

  return (
    <main className="page-main" style={{ maxWidth: 1120 }}>
      <div className="page-head">
        <div className="page-head-title">
          <h1>我的感悟集</h1>
          <p>跨知识库汇总全部阅读感悟与双向引用，支持筛选、行内编辑与导出 Markdown</p>
        </div>
        <div className="page-head-actions">
          <button type="button" className="hub-btn hub-btn-sm" onClick={exportAllMarkdown}>
            导出全部 Markdown
          </button>
        </div>
      </div>

      <div className="search-strip">
        <input
          type="search"
          className="text-input search-box"
          placeholder="搜索篇名、作者、感悟正文或标签…"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
      </div>

      <div className="filter-bar">
        <button
          type="button"
          className={`pill${currentTopic === 'ALL' ? ' active' : ''}`}
          onClick={() => setCurrentTopic('ALL')}
        >
          全部专题
        </button>
        {topics.map((t) => (
          <button
            key={t}
            type="button"
            className={`pill${currentTopic === t ? ' active' : ''}`}
            onClick={() => setCurrentTopic(t)}
          >
            {t}
          </button>
        ))}

        <span className="pill-sep" />

        {([
          ['ALL', '全部状态'],
          ['重点收藏', '重点收藏'],
          ['已读', '已读']
        ] as const).map(([val, label]) => (
          <button
            key={val}
            type="button"
            className={`pill${currentStatus === val ? ' active' : ''}`}
            onClick={() => setCurrentStatus(val)}
          >
            {label}
          </button>
        ))}

        <span className="count-note">共 {shown.length} 条</span>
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

      <section className="notes-list" aria-live="polite">
        {shown.length === 0 ? (
          <div className="empty-box">
            <p>
              {notesList.length === 0
                ? '云端感悟集还是空的。打开一篇课文或笔记写下第一条感悟吧！'
                : '没有符合当前筛选条件的感悟。'}
            </p>
          </div>
        ) : (
          shown.map((it) => {
            const tName = it.topicTitle || it.topic || '未分类';
            const isEditing = editingKey === it.docKey;
            const target = resolveInternalRoute(it.url);
            const renderedBody = !isEditing
              ? parseMarkdown(it.body || it.excerpt || '（仅标记状态，无正文感悟）', {
                  resolveWikiLink: (linkTarget) => {
                    const hit = linkRegistry.resolve(linkTarget);
                    return hit ? { href: hit.url, title: hit.subtitle } : null;
                  }
                })
              : null;

            return (
              <article key={it.docKey} className="entry">
                <div className="entry-head">
                  <div className="entry-title-wrap">
                    <span className="badge badge-cat">{tName}</span>
                    <span className="entry-title">{it.title || it.docKey}</span>
                    {it.author && <span className="entry-author">{it.author}</span>}
                    {it.status === '重点收藏' && <span className="badge badge-star">重点收藏</span>}
                    {it.status === '已读' && <span className="badge badge-read">已读</span>}
                  </div>
                  <span className="entry-time">{it.updatedAtDisplay}</span>
                </div>

                {!isEditing && renderedBody && (
                  <div
                    className="entry-excerpt md-body-compact"
                    onClick={handleBodyClick}
                    dangerouslySetInnerHTML={{ __html: renderedBody.html }}
                  />
                )}

                <div className="entry-foot">
                  <div className="tag-list">
                    {it.tags.map((t) => (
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

                  <div className="entry-actions">
                    {target && (
                      target.external ? (
                        <a
                          className="orig-link"
                          href={target.path}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          查看原文 →
                        </a>
                      ) : (
                        <button
                          type="button"
                          className="orig-link"
                          onClick={() => navigate(target.path)}
                        >
                          查看原文 →
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      className="hub-btn hub-btn-sm"
                      onClick={() => startEdit(it)}
                    >
                      {isEditing ? '收起' : '编辑'}
                    </button>
                    <button
                      type="button"
                      className="hub-btn hub-btn-danger hub-btn-sm"
                      disabled={saving}
                      onClick={() => void handleDelete(it)}
                    >
                      {confirmDelKey === it.docKey ? '确认删除？' : '删除'}
                    </button>
                    {confirmDelKey === it.docKey && (
                      <button
                        type="button"
                        className="hub-btn hub-btn-sm"
                        onClick={() => setConfirmDelKey('')}
                      >
                        取消
                      </button>
                    )}
                  </div>
                </div>

                {isEditing && (
                  <div
                    className="inline-editor"
                    onKeyDown={(e) => {
                      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                        e.preventDefault();
                        void commitEdit(it);
                      }
                    }}
                  >
                    <textarea
                      className="journal-textarea"
                      value={editBody}
                      disabled={saving}
                      onChange={(e) => setEditBody(e.target.value)}
                    />
                    <div className="journal-meta-row">
                      <input
                        className="text-input"
                        style={{ flex: 1, minWidth: 160 }}
                        placeholder="标签（空格或逗号分隔）"
                        value={editTags}
                        disabled={saving}
                        onChange={(e) => setEditTags(e.target.value)}
                      />
                      <select
                        className="select-input"
                        value={editStatus}
                        disabled={saving}
                        onChange={(e) => setEditStatus(e.target.value as NoteStatus)}
                      >
                        <option value="">未标记</option>
                        <option value="已读">已读</option>
                        <option value="重点收藏">重点收藏</option>
                      </select>
                    </div>
                    <div className="journal-actions">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <button
                          type="button"
                          className="wiki-insert-btn"
                          onClick={() => setLinkPickerOpen(true)}
                        >
                          [[ 插入引用
                        </button>
                        <span className="snw-status">按 Ctrl+S 快速保存</span>
                      </div>
                      <div className="journal-actions-right">
                        <button
                          type="button"
                          className="hub-btn hub-btn-sm"
                          onClick={() => setEditingKey('')}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          className="hub-btn hub-btn-primary hub-btn-sm"
                          disabled={saving}
                          onClick={() => void commitEdit(it)}
                        >
                          保存到云端
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </article>
            );
          })
        )}
      </section>

      <WikiLinkPickerModal
        open={linkPickerOpen}
        onClose={() => setLinkPickerOpen(false)}
        onPick={(token) => setEditBody((prev) => (prev ? `${prev} ${token}` : token))}
      />
    </main>
  );
}
