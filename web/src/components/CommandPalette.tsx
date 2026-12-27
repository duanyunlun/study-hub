import { useEffect, useMemo, useRef, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import { resolveInternalRoute } from '../lib/helpers';

interface CommandPaletteProps {
  navigate: (to: string) => void;
}

interface SearchHit {
  id: string;
  kind: '云端笔记' | '内置专题' | '我的感悟';
  title: string;
  subtitle: string;
  badgeClass: string;
  onSelect: () => void;
}

export function CommandPalette({ navigate }: CommandPaletteProps) {
  const {
    commandOpen,
    setCommandOpen,
    docsList,
    catalog,
    notesList
  } = useKnowledge();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!commandOpen) return;
    setQuery('');
    setSelectedIdx(0);
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [commandOpen]);

  const results = useMemo<SearchHit[]>(() => {
    const kw = query.trim().toLowerCase();
    const hits: SearchHit[] = [];

    docsList.forEach((doc) => {
      const hay = [doc.title, doc.category, doc.summary, doc.tags.join(' '), doc.content.slice(0, 600)]
        .join(' ')
        .toLowerCase();
      if (!kw || hay.includes(kw)) {
        hits.push({
          id: 'doc:' + doc.id,
          kind: '云端笔记',
          title: doc.title,
          subtitle: `${doc.category}${doc.updatedAtDisplay ? ' · ' + doc.updatedAtDisplay : ''}`,
          badgeClass: 'badge-cloud',
          onSelect: () => navigate(`/docs/${doc.id}`)
        });
      }
    });

    catalog.forEach((it) => {
      const hay = [it.title, it.category, it.summary, (it.tags || []).join(' ')]
        .join(' ')
        .toLowerCase();
      if (!kw || hay.includes(kw)) {
        hits.push({
          id: 'cat:' + it.slug,
          kind: '内置专题',
          title: it.title,
          subtitle: `${it.category}${it.stats ? ' · ' + it.stats : ''}`,
          badgeClass: 'badge-app',
          onSelect: () => {
            const target = resolveInternalRoute(it.url);
            if (!target) return;
            if (target.external) window.open(target.path, '_blank', 'noopener,noreferrer');
            else navigate(target.path);
          }
        });
      }
    });

    notesList.forEach((note) => {
      const hay = [note.title, note.author, note.topicTitle, note.tags.join(' '), note.body]
        .join(' ')
        .toLowerCase();
      if (!kw || hay.includes(kw)) {
        hits.push({
          id: 'note:' + note.docKey,
          kind: '我的感悟',
          title: note.title,
          subtitle: `${note.topicTitle || note.topic} · ${note.excerpt || '已标记状态'}`,
          badgeClass: 'badge-cat',
          onSelect: () => {
            const target = resolveInternalRoute(note.url);
            if (target && !target.external) navigate(target.path);
            else navigate('/notes');
          }
        });
      }
    });

    return hits.slice(0, 24);
  }, [query, docsList, catalog, notesList, navigate]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  if (!commandOpen) return null;

  const choose = (hit: SearchHit) => {
    setCommandOpen(false);
    hit.onSelect();
  };

  return (
    <div
      className="modal-backdrop align-top"
      role="dialog"
      aria-modal="true"
      aria-label="全局搜索"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCommandOpen(false);
      }}
    >
      <div className="cmd-card">
        <input
          ref={inputRef}
          type="search"
          className="cmd-input"
          placeholder="搜索云端笔记、专题资料、感悟正文或标签…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setCommandOpen(false);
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
            <div className="cmd-empty">没有找到匹配的内容</div>
          ) : (
            results.map((hit, idx) => (
              <button
                key={hit.id}
                type="button"
                className={`cmd-item${idx === selectedIdx ? ' selected' : ''}`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => choose(hit)}
              >
                <div className="cmd-item-main">
                  <div className="cmd-item-title">{hit.title}</div>
                  <div className="cmd-item-sub">{hit.subtitle}</div>
                </div>
                <span className={`badge ${hit.badgeClass}`}>{hit.kind}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
