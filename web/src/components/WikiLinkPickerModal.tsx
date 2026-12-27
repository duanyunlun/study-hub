import { useEffect, useMemo, useRef, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import type { WikiLinkTarget } from '../lib/types';

interface WikiLinkPickerModalProps {
  open: boolean;
  onClose: () => void;
  onPick: (token: string, target: WikiLinkTarget) => void;
}

const KIND_LABELS: Record<WikiLinkTarget['kind'], { label: string; cls: string }> = {
  pack: { label: '知识库', cls: 'badge-app' },
  doc: { label: '单篇笔记', cls: 'badge-cloud' },
  article: { label: '文集文章', cls: 'badge-cloud' },
  corpus: { label: '语料篇目', cls: 'badge-star' },
  note: { label: '感悟', cls: 'badge-cat' }
};

export function WikiLinkPickerModal({ open, onClose, onPick }: WikiLinkPickerModalProps) {
  const { linkRegistry, ensureCorpusIndexesLoaded } = useKnowledge();
  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setSelectedIdx(0);
    void ensureCorpusIndexesLoaded();
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [open, ensureCorpusIndexesLoaded]);

  const results = useMemo(() => {
    const kw = query.trim().toLowerCase();
    const list = linkRegistry.allTargets.filter((t) => {
      if (!kw) return true;
      return (
        t.title.toLowerCase().includes(kw) ||
        t.docKey.toLowerCase().includes(kw) ||
        t.subtitle.toLowerCase().includes(kw)
      );
    });
    return list.slice(0, 30);
  }, [query, linkRegistry]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!open) return null;

  const choose = (item: WikiLinkTarget) => {
    const cleanLabel = item.title.replace(/\|/g, ' ').replace(/[\[\]]/g, '').trim();
    const token = `[[${item.docKey}|${cleanLabel}]]`;
    onPick(token, item);
    onClose();
  };

  return (
    <div
      className="modal-backdrop align-top"
      role="dialog"
      aria-modal="true"
      aria-label="插入双向引用"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="cmd-card">
        <div className="picker-head">
          <span>插入双向引用</span>
          <button type="button" className="orig-link" onClick={onClose}>
            关闭
          </button>
        </div>
        <input
          ref={inputRef}
          type="search"
          className="cmd-input"
          placeholder="搜索课文、文集文章、笔记标题或 docKey…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              onClose();
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              setSelectedIdx((i) => Math.min(results.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setSelectedIdx((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && results[selectedIdx]) {
              e.preventDefault();
              choose(results[selectedIdx]);
            }
          }}
        />
        <div className="cmd-list">
          {results.length === 0 ? (
            <div className="cmd-empty">没有找到可引用的条目</div>
          ) : (
            results.map((item, idx) => {
              const badge = KIND_LABELS[item.kind];
              return (
                <button
                  key={`${item.kind}:${item.docKey}`}
                  type="button"
                  className={`cmd-item${idx === selectedIdx ? ' selected' : ''}`}
                  onMouseEnter={() => setSelectedIdx(idx)}
                  onClick={() => choose(item)}
                >
                  <div className="cmd-item-main">
                    <div className="cmd-item-title">{item.title}</div>
                    <div className="cmd-item-sub">
                      {item.subtitle} · <code>{item.docKey}</code>
                    </div>
                  </div>
                  <span className={`badge ${badge.cls}`}>{badge.label}</span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
