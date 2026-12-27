import { useEffect, useMemo, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import { parseMarkdown } from '../lib/markdown';

interface StaticMarkdownPageProps {
  search: string;
  navigate: (to: string) => void;
}

export function StaticMarkdownPage({ search, navigate }: StaticMarkdownPageProps) {
  const { setNoteContext, recordRecentKey } = useKnowledge();
  const params = useMemo(() => new URLSearchParams(search), [search]);
  const rawSrc = (params.get('src') || '').trim();
  const titleParam = (params.get('title') || '').trim();
  const slugParam = (params.get('slug') || '').trim();

  const [md, setMd] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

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

  const rendered = useMemo(() => parseMarkdown(md), [md]);
  const displayTitle = titleParam || rendered.toc[0]?.text || 'Markdown 笔记';

  useEffect(() => {
    if (!validatedPath) return;
    document.title = `${displayTitle} · 个人知识库`;
    const docKey = 'md/' + (slugParam || validatedPath.rel.replace(/\.md$/i, ''));
    setNoteContext({
      docKey,
      title: displayTitle,
      topic: 'md',
      topicTitle: '内置笔记',
      url: `/read${search}`
    });
    if (slugParam) recordRecentKey(`cat:${slugParam}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayTitle, slugParam, validatedPath?.rel, search, setNoteContext]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
      <div className="doc-toolbar">
        <div className="doc-toolbar-left">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← 返回书架
          </button>
          <span className="badge badge-markdown">内置笔记</span>
          <strong style={{ fontSize: 14 }}>{displayTitle}</strong>
        </div>
      </div>

      {loading ? (
        <div className="state-center">正在加载文档…</div>
      ) : error ? (
        <main className="page-main">
          <div className="empty-box">{error}</div>
        </main>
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
            <article
              className="article-wrap md-body"
              dangerouslySetInnerHTML={{ __html: rendered.html }}
            />
          </main>
        </div>
      )}
    </div>
  );
}
