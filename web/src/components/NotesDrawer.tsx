import { useEffect, useMemo, useRef, useState } from 'react';
import { WikiLinkPickerModal } from './WikiLinkPickerModal';
import { useKnowledge } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import { parseTags } from '../lib/helpers';
import type { NoteStatus } from '../lib/types';
import { extractWikiLinks } from '../lib/wikilinks';

interface NotesDrawerProps {
  navigate: (to: string) => void;
}

export function NotesDrawer({ navigate }: NotesDrawerProps) {
  const {
    user,
    accessDenied,
    notesMap,
    noteContext,
    linkRegistry,
    drawerOpen,
    setDrawerOpen,
    saveNote,
    deleteNote,
    setAccountModalOpen,
    setCommandOpen,
    pushToast
  } = useKnowledge();

  const existing = noteContext ? notesMap[noteContext.docKey] : undefined;
  const isOnline = Boolean(user && !accessDenied);

  const [body, setBody] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [status, setStatus] = useState<NoteStatus>('');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [linkPickerOpen, setLinkPickerOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setConfirmDelete(false);
    setErrorMsg('');
    if (!dirty) {
      setBody(existing?.body || '');
      setTagsInput(existing ? existing.tags.join(' ') : '');
      setStatus(existing?.status || '');
    }
  }, [noteContext?.docKey, existing?.id, existing?.updatedAtDisplay, existing?.body, dirty]);

  useEffect(() => {
    setDirty(false);
    setBody(existing?.body || '');
    setTagsInput(existing ? existing.tags.join(' ') : '');
    setStatus(existing?.status || '');
    setConfirmDelete(false);
    setErrorMsg('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteContext?.docKey]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !linkPickerOpen) setDrawerOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [drawerOpen, linkPickerOpen, setDrawerOpen]);

  const outgoingLinks = useMemo(
    () =>
      extractWikiLinks(body).map((l) => ({
        ...l,
        resolved: linkRegistry.resolve(l.target)
      })),
    [body, linkRegistry]
  );

  const insertWikiToken = (token: string) => {
    const el = textareaRef.current;
    if (!el) {
      setBody((prev) => (prev ? `${prev} ${token}` : token));
      setDirty(true);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? start;
    const next = body.slice(0, start) + token + body.slice(end);
    setBody(next);
    setDirty(true);
    window.setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 10);
  };

  const handleSave = async () => {
    if (!noteContext || saving) return;
    const cleanBody = body.trim();
    const parsedTags = parseTags(tagsInput);
    if (!cleanBody && !status && parsedTags.length === 0) {
      setErrorMsg('请先写点感悟、标签或选择阅读状态。');
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await saveNote({
        docKey: noteContext.docKey,
        title: noteContext.title,
        topic: noteContext.topic,
        topicTitle: noteContext.topicTitle,
        author: noteContext.author || '',
        url: noteContext.url,
        tags: parsedTags,
        status,
        body: cleanBody
      });
      setDirty(false);
      pushToast('感悟已实时同步至云端', 'ok');
    } catch (err) {
      setErrorMsg(formatUiError(err));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!noteContext || !existing || saving) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    setErrorMsg('');
    try {
      await deleteNote(noteContext.docKey);
      setBody('');
      setTagsInput('');
      setStatus('');
      setDirty(false);
      setConfirmDelete(false);
      pushToast('已删除该篇感悟', 'info');
    } catch (err) {
      setErrorMsg(formatUiError(err));
    } finally {
      setSaving(false);
    }
  };

  const statusText = saving
    ? '正在保存…'
    : dirty
      ? '未保存（Ctrl+S）'
      : existing?.updatedAtDisplay
        ? `已同步 · ${existing.updatedAtDisplay}`
        : '暂无感悟，可直接记录';

  const statusClass = saving
    ? 'snw-status'
    : dirty
      ? 'snw-status warn'
      : existing
        ? 'snw-status ok'
        : 'snw-status';

  return (
    <>
      <button
        type="button"
        className="snw-fab"
        id="btn-notes-fab"
        aria-label="打开云端感悟抽屉"
        title="打开感悟"
        onClick={() => setDrawerOpen(!drawerOpen)}
      >
        <span className="snw-fab-dots">
          <span className={`sync-dot${isOnline ? ' on' : ''}`} />
          {existing && <span className="snw-note-dot" title="当前页面已有感悟" />}
        </span>
        <span className="snw-fab-text">感悟</span>
      </button>

      <div
        className={`snw-backdrop${drawerOpen ? ' open' : ''}`}
        onClick={() => setDrawerOpen(false)}
      />

      <aside
        className={`snw-drawer${drawerOpen ? ' open' : ''}`}
        aria-hidden={!drawerOpen}
        aria-label="云端感悟侧栏"
      >
        <div className="snw-head">
          <div className="snw-head-info">
            <div className="snw-head-top">
              {noteContext && (
                <span className="snw-badge">{noteContext.topicTitle || noteContext.topic}</span>
              )}
              <span className="snw-head-label">云端感悟</span>
            </div>
            <h2 className="snw-head-title">{noteContext?.title || '我的感悟'}</h2>
          </div>
          <button
            type="button"
            className="snw-close"
            aria-label="关闭抽屉"
            onClick={() => setDrawerOpen(false)}
          >
            ×
          </button>
        </div>

        <div className="snw-links">
          <div style={{ display: 'flex', gap: 12 }}>
            <button
              type="button"
              className="orig-link"
              onClick={() => {
                setDrawerOpen(false);
                navigate('/notes');
              }}
            >
              打开感悟集 →
            </button>
            <button
              type="button"
              className="orig-link"
              style={{ color: 'var(--text-sec)' }}
              onClick={() => {
                setDrawerOpen(false);
                navigate('/');
              }}
            >
              返回书架
            </button>
          </div>
          <button
            type="button"
            className="orig-link"
            style={{ color: 'var(--text-sec)' }}
            onClick={() => setAccountModalOpen(true)}
          >
            云端账号
          </button>
        </div>

        <div className="snw-body">
          {!noteContext ? (
            <div className="empty-box">
              <p>当前未选中具体篇目，可直接前往感悟集总览查看全部记录。</p>
              <button
                type="button"
                className="hub-btn hub-btn-primary hub-btn-sm"
                onClick={() => {
                  setDrawerOpen(false);
                  navigate('/notes');
                }}
              >
                前往感悟集
              </button>
            </div>
          ) : (
            <section
              className="snw-panel"
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  void handleSave();
                }
              }}
            >
              <div className="snw-panel-head">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="snw-panel-title">我的感悟</span>
                  <button
                    type="button"
                    className="wiki-insert-btn"
                    onClick={() => setLinkPickerOpen(true)}
                  >
                    [[ 引用
                  </button>
                </div>
                <span className={statusClass}>{statusText}</span>
              </div>

              <textarea
                ref={textareaRef}
                className="journal-textarea"
                style={{ minHeight: 230 }}
                placeholder="记下此刻的想法、摘句或理解（支持 Markdown 与 [[双向引用]]，Ctrl+S 保存）…"
                value={body}
                disabled={saving}
                onChange={(e) => {
                  setBody(e.target.value);
                  setDirty(true);
                }}
              />

              {outgoingLinks.length > 0 && (
                <div className="outgoing-chips" style={{ marginTop: 8 }}>
                  {outgoingLinks.map((item) =>
                    item.resolved ? (
                      <button
                        key={`${item.target}|${item.label}`}
                        type="button"
                        className="wiki-chip"
                        onClick={() => {
                          setDrawerOpen(false);
                          navigate(item.resolved!.url);
                        }}
                      >
                        [[{item.label}]]
                      </button>
                    ) : (
                      <button
                        key={`${item.target}|${item.label}`}
                        type="button"
                        className="wiki-chip is-missing"
                        onClick={() => setCommandOpen(true)}
                      >
                        [[{item.label}]]
                      </button>
                    )
                  )}
                </div>
              )}

              <div className="journal-meta-row">
                <input
                  className="text-input"
                  style={{ flex: 1, minWidth: 140 }}
                  placeholder="标签（空格或逗号分隔）"
                  value={tagsInput}
                  disabled={saving}
                  onChange={(e) => {
                    setTagsInput(e.target.value);
                    setDirty(true);
                  }}
                />
                <select
                  className="select-input"
                  aria-label="阅读状态"
                  value={status}
                  disabled={saving}
                  onChange={(e) => {
                    setStatus(e.target.value as NoteStatus);
                    setDirty(true);
                  }}
                >
                  <option value="">未标记</option>
                  <option value="已读">已读</option>
                  <option value="重点收藏">重点收藏</option>
                </select>
              </div>

              {errorMsg && (
                <div className="snw-alert" role="alert">
                  {errorMsg}
                </div>
              )}

              <div className="journal-actions">
                <div className="journal-actions-left">
                  {existing && (
                    <>
                      <button
                        type="button"
                        className="hub-btn hub-btn-danger hub-btn-sm"
                        disabled={saving}
                        onClick={() => void handleDelete()}
                      >
                        {confirmDelete ? '确认删除？' : '删除'}
                      </button>
                      {confirmDelete && (
                        <button
                          type="button"
                          className="hub-btn hub-btn-sm"
                          onClick={() => setConfirmDelete(false)}
                        >
                          取消
                        </button>
                      )}
                    </>
                  )}
                </div>
                <div className="journal-actions-right">
                  <button
                    type="button"
                    className="hub-btn hub-btn-primary hub-btn-sm"
                    disabled={saving}
                    onClick={() => void handleSave()}
                  >
                    保存到云端
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
      </aside>

      <WikiLinkPickerModal
        open={linkPickerOpen}
        onClose={() => setLinkPickerOpen(false)}
        onPick={(token) => insertWikiToken(token)}
      />
    </>
  );
}
