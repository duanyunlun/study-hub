import { useMemo } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import { computeBacklinks, extractWikiLinks } from '../lib/wikilinks';

interface BacklinksPanelProps {
  docKey: string;
  title: string;
  bodyText?: string;
  navigate: (to: string) => void;
  compact?: boolean;
}

const KIND_LABELS: Record<'doc' | 'article' | 'note', string> = {
  doc: '单篇笔记',
  article: '文集文章',
  note: '我的感悟'
};

export function BacklinksPanel({
  docKey,
  title,
  bodyText = '',
  navigate,
  compact = false
}: BacklinksPanelProps) {
  const { docsList, notesList, collectionsMap, linkRegistry, setCommandOpen } = useKnowledge();

  const backlinks = useMemo(
    () => computeBacklinks(docKey, title, docsList, notesList, collectionsMap),
    [docKey, title, docsList, notesList, collectionsMap]
  );

  const outgoing = useMemo(() => {
    if (!bodyText) return [];
    return extractWikiLinks(bodyText).map((l) => ({
      ...l,
      resolved: linkRegistry.resolve(l.target)
    }));
  }, [bodyText, linkRegistry]);

  if (backlinks.length === 0 && outgoing.length === 0) {
    return null;
  }

  return (
    <section className={`backlinks-panel${compact ? ' is-compact' : ''}`} aria-label="知识关联与反向引用">
      {outgoing.length > 0 && (
        <div className="backlinks-group">
          <div className="backlinks-head">
            <span>本文引用</span>
            <span className="backlinks-count">{outgoing.length}</span>
          </div>
          <div className="outgoing-chips">
            {outgoing.map((item) =>
              item.resolved ? (
                <button
                  key={`${item.target}|${item.label}`}
                  type="button"
                  className="wiki-chip"
                  onClick={() => navigate(item.resolved!.url)}
                  title={item.resolved.subtitle}
                >
                  [[{item.label}]]
                </button>
              ) : (
                <button
                  key={`${item.target}|${item.label}`}
                  type="button"
                  className="wiki-chip is-missing"
                  onClick={() => setCommandOpen(true)}
                  title="尚未找到对应条目，点击全局搜索"
                >
                  [[{item.label}]]
                </button>
              )
            )}
          </div>
        </div>
      )}

      {backlinks.length > 0 && (
        <div className="backlinks-group">
          <div className="backlinks-head">
            <span>反向引用（提到过此篇）</span>
            <span className="backlinks-count">{backlinks.length}</span>
          </div>
          <div className="backlinks-list">
            {backlinks.map((hit) => (
              <button
                key={`${hit.sourceKind}:${hit.docKey}`}
                type="button"
                className="backlink-card"
                onClick={() => navigate(hit.url)}
              >
                <div className="backlink-card-top">
                  <span className="badge badge-cat">{KIND_LABELS[hit.sourceKind]}</span>
                  <strong className="backlink-card-title">{hit.title}</strong>
                </div>
                <div className="backlink-card-sub">{hit.subtitle}</div>
                {hit.snippet && <p className="backlink-card-snippet">{hit.snippet}</p>}
              </button>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
