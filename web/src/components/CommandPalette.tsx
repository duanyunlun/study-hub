import { useEffect, useMemo, useRef, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import { resolveInternalRoute } from '../lib/helpers';

interface CommandPaletteProps {
  navigate: (to: string) => void;
}

interface SearchHit {
  id: string;
  kind: string;
  title: string;
  subtitle: string;
  badgeClass: string;
  onSelect: () => void;
}

export function CommandPalette({ navigate }: CommandPaletteProps) {
  const {
    commandOpen,
    setCommandOpen,
    setCreatePackModalOpen,
    packs,
    docsList,
    collectionsMap,
    loadedCorpusEntries,
    ensureCorpusIndexesLoaded,
    notesList
  } = useKnowledge();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!commandOpen) return;
    setQuery('');
    setSelectedIdx(0);
    void ensureCorpusIndexesLoaded();
    window.setTimeout(() => inputRef.current?.focus(), 10);
  }, [commandOpen, ensureCorpusIndexesLoaded]);

  const results = useMemo<SearchHit[]>(() => {
    const kw = query.trim().toLowerCase();
    const hits: SearchHit[] = [];

    if (!kw) {
      hits.push({
        id: 'act:new-pack',
        kind: '快捷操作',
        title: '+ 新建云端知识库（文集 / 批量导入文件夹）',
        subtitle: '创建多作者文章集、读书体系或讲义合集',
        badgeClass: 'badge-cloud',
        onSelect: () => setCreatePackModalOpen(true)
      });
      hits.push({
        id: 'act:new-doc',
        kind: '快捷操作',
        title: '+ 新建单篇笔记',
        subtitle: '写入独立 Markdown 笔记并支持双向引用',
        badgeClass: 'badge-cloud',
        onSelect: () => navigate('/docs/new')
      });
    }

    packs.forEach((p) => {
      if (p.status === 'archived') return;
      const hay = [p.title, p.category, p.summary, p.defaultAuthor || '', p.tags.join(' ')]
        .join(' ')
        .toLowerCase();
      if (!kw || hay.includes(kw)) {
        hits.push({
          id: 'pack:' + p.id,
          kind: p.source === 'cloud' ? '云端文集' : p.engine === 'corpus' ? '精读语料' : '知识包',
          title: p.title,
          subtitle: `${p.category}${p.stats ? ' · ' + p.stats : ''}`,
          badgeClass: p.source === 'cloud' ? 'badge-cloud' : p.engine === 'corpus' ? 'badge-star' : 'badge-app',
          onSelect: () => {
            if (p.engine === 'external') window.open(p.url, '_blank', 'noopener,noreferrer');
            else navigate(p.url);
          }
        });
      }
    });

    docsList.forEach((doc) => {
      if (doc.status === 'archived') return;
      const col = doc.collectionId ? collectionsMap[doc.collectionId] : undefined;
      const hay = [
        doc.title,
        doc.author,
        doc.group,
        doc.category,
        doc.summary,
        col?.title || '',
        doc.tags.join(' '),
        doc.content.slice(0, 600)
      ]
        .join(' ')
        .toLowerCase();
      if (!kw || hay.includes(kw)) {
        hits.push({
          id: 'doc:' + doc.id,
          kind: col ? '文集文章' : '单篇笔记',
          title: doc.title,
          subtitle: col
            ? `${col.title}${doc.author ? ' · ' + doc.author : ''}`
            : `${doc.category}${doc.author ? ' · ' + doc.author : ''}`,
          badgeClass: 'badge-cloud',
          onSelect: () =>
            navigate(col ? `/kb/${col.id}?item=${encodeURIComponent(doc.id)}` : `/docs/${doc.id}`)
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

    if (kw) {
      let corpusAdded = 0;
      for (let i = 0; i < loadedCorpusEntries.length && corpusAdded < 18; i++) {
        const entry = loadedCorpusEntries[i];
        const hay = `${entry.title} ${entry.author} ${entry.groupName} ${entry.packTitle}`.toLowerCase();
        if (hay.includes(kw)) {
          corpusAdded += 1;
          hits.push({
            id: 'corpus:' + entry.docKey,
            kind: '语料篇目',
            title: `《${entry.title}》`,
            subtitle: `${entry.packTitle} · ${entry.groupName} · ${entry.author}`,
            badgeClass: 'badge-star',
            onSelect: () => navigate(entry.url)
          });
        }
      }
    }

    return hits.slice(0, 32);
  }, [query, packs, docsList, collectionsMap, notesList, loadedCorpusEntries, navigate, setCreatePackModalOpen]);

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
          placeholder="搜索全部知识库、作者、课文篇目、笔记或感悟…"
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
