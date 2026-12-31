import { useEffect, useMemo, useState, type MouseEvent } from 'react';
import { BacklinksPanel } from '../components/BacklinksPanel';
import { useKnowledge } from '../context/KnowledgeContext';
import { parseMarkdown } from '../lib/markdown';
import type { KnowledgePack } from '../lib/types';

interface StaticMarkdownPageProps {
  pack?: KnowledgePack;
  search: string;
  navigate: (to: string) => void;
}

export function StaticMarkdownPage({ pack, search, navigate }: StaticMarkdownPageProps) {
  const { setNoteContext, recordRecentKey, linkRegistry, setCommandOpen } = useKnowledge();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const rawSrc = pack
    ? `/lib/${pack.slug}/${(pack.entryPath || 'content.md').replace(/^\/+/, '')}`
    : (params.get('src') || '').trim();
  const titleParam = pack ? pack.title : (params.get('title') || '').trim();
  const slugParam = pack ? pack.slug : (params.get('slug') || '').trim();

  const [md, setMd] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mobileTocOpen, setMobileTocOpen] = useState(false);

  const validatedPath = useMemo(() => {
    const cleaned = rawSrc
      .replace(/^\.\.\/\.\.\/lib\//, '')
      .replace(/^\.?\/?lib\//, '');
    const segs = cleaned ? cleaned.split('/') : [];
    const ok =
      Boolean(cleaned) &&
      cleaned.toLowerCase().endsWith('.md') &&
      !cleaned.includes('\\') &&
      !cleaned.includes(':') &&
      segs.every((s) => s && s !== '.' && s !== '..');
    return ok ? { rel: cleaned, segs } : null;
  }, [rawSrc]);

  useEffect(() => {
    if (!validatedPath) {
      setLoading(false);
      setError('无效的文档路径（仅支持读取 lib/ 下的 Markdown 文件）。');
      return;
    }
    let alive = true;
    setLoading(true);
    setError('');
    const fetchUrl = '/lib/' + validatedPath.segs.map((s) => encodeURIComponent(s)).join('/');
    fetch(fetchUrl, { credentials: 'same-origin' })
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .then((text) => {
        if (!alive) return;
        setMd(text);
        setLoading(false);
      })
      .catch(() => {
        if (!alive) return;
        setError('无法加载文档内容。');
        setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [validatedPath]);

  const rendered = useMemo(
    () =>
      parseMarkdown(md, {
        resolveWikiLink: (target) => {
          const hit = linkRegistry.resolve(target);
          return hit ? { href: hit.url, title: hit.subtitle } : null;
        }
      }),
    [md, linkRegistry]
  );

  const displayTitle = titleParam || rendered.toc[0]?.text || 'Markdown 笔记';
  const docKey = validatedPath ? 'md/' + (slugParam || validatedPath.rel.replace(/\.md$/i, '')) : '';

  useEffect(() => {
    if (!validatedPath) return;
    document.title = `${displayTitle} · 个人知识库`;
    setNoteContext({
      docKey,
      title: displayTitle,
      topic: 'md',
      topicTitle: pack ? pack.category : '内置指南',
      url: pack ? `/kb/${encodeURIComponent(pack.slug)}` : `/read${search}`
    });
    if (pack) recordRecentKey(`pack:${pack.slug}`);
    else if (slugParam) recordRecentKey(`cat:${slugParam}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayTitle, docKey, slugParam, validatedPath?.rel, search, pack?.slug, setNoteContext]);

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

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div className="doc-toolbar">
        <div className="doc-toolbar-left">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← 返回书架
          </button>
          <span className="badge badge-markdown">{pack?.category || '内置指南'}</span>
          <strong style={{ fontSize: 14 }}>{displayTitle}</strong>
        </div>
        {!loading && !error && rendered.toc.length > 0 && (
          <div className="doc-toolbar-right mobile-only-ctrl">
            <button
              type="button"
              className="hub-btn hub-btn-sm"
              aria-expanded={mobileTocOpen}
              onClick={() => setMobileTocOpen((v) => !v)}
            >
              {mobileTocOpen ? '收起目录 ▴' : `目录 (${rendered.toc.length}) ▾`}
            </button>
          </div>
        )}
      </div>

      {loading ? (
        <div className="state-center">正在加载文档…</div>
      ) : error ? (
        <main className="page-main">
          <div className="empty-box">{error}</div>
        </main>
      ) : (
        <div className="reader-layout">
          <aside className={`toc-sidebar${mobileTocOpen ? ' mobile-open' : ''}`} aria-label="文档目录">
            <div className="toc-head">本页目录</div>
            {rendered.toc.length === 0 ? (
              <div style={{ fontSize: 12, color: 'var(--text-muted)', padding: '4px 8px' }}>暂无标题</div>
            ) : (
              rendered.toc.map((h) => (
                <a
                  key={h.id}
                  className={`toc-link toc-lvl-${h.level}`}
                  href={`#${h.id}`}
                  onClick={() => setMobileTocOpen(false)}
                >
                  {h.text}
                </a>
              ))
            )}
          </aside>
          <main className="article-scroll">
            <div className="article-wrap">
              <article
                className="md-body"
                onClick={handleArticleClick}
                dangerouslySetInnerHTML={{ __html: rendered.html }}
              />
              <BacklinksPanel
                docKey={docKey}
                title={displayTitle}
                bodyText={md}
                navigate={navigate}
              />
            </div>
          </main>
        </div>
      )}
    </div>
  );
}
