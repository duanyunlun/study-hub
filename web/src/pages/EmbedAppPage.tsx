import { useCallback, useEffect, useRef, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import type { KnowledgePack } from '../lib/types';

interface EmbedAppPageProps {
  pack: KnowledgePack;
  search: string;
  navigate: (to: string) => void;
}

export function EmbedAppPage({ pack, search, navigate }: EmbedAppPageProps) {
  const { theme, setNoteContext, setDrawerOpen, recordRecentKey } = useKnowledge();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [childTitle, setChildTitle] = useState('');

  const entryPath = (pack.entryPath || 'index.html').replace(/^\/+/, '');
  const iframeSrc = `/lib/${encodeURIComponent(pack.slug)}/${entryPath
    .split('/')
    .map((s) => encodeURIComponent(s))
    .join('/')}${search}`;

  const pushThemeToIframe = useCallback(() => {
    const frame = iframeRef.current;
    if (!frame) return;
    try {
      const doc = frame.contentDocument;
      if (doc?.documentElement) {
        doc.documentElement.setAttribute('data-theme', theme);
      }
    } catch {
      // Ignore unexpected document access error
    }
    try {
      frame.contentWindow?.postMessage(
        { type: 'study-hub:theme', theme },
        window.location.origin
      );
    } catch {
      // Ignore postMessage failure
    }
  }, [theme]);

  useEffect(() => {
    document.title = `${pack.title} · 个人知识库`;
    recordRecentKey(`pack:${pack.slug}`);
    setChildTitle('');
    setNoteContext({
      docKey: `app/${pack.slug}`,
      title: pack.title,
      topic: pack.slug,
      topicTitle: pack.title,
      url: `/kb/${encodeURIComponent(pack.slug)}`
    });
  }, [pack.slug, pack.title, setNoteContext, recordRecentKey]);

  useEffect(() => {
    pushThemeToIframe();
  }, [pushThemeToIframe]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (ev.origin !== window.location.origin) return;
      if (ev.source !== iframeRef.current?.contentWindow) return;
      const data = ev.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'study-hub:ready') {
        pushThemeToIframe();
      } else if (data.type === 'study-hub:open-notes') {
        setDrawerOpen(true);
      } else if (data.type === 'study-hub:context') {
        const rawKey = typeof data.docKey === 'string' ? data.docKey.trim() : '';
        const rawTitle = typeof data.title === 'string' ? data.title.trim() : '';
        const rawAuthor = typeof data.author === 'string' ? data.author.trim() : '';
        const rawUrl = typeof data.url === 'string' ? data.url.trim() : '';
        const safeKey = rawKey || `app/${pack.slug}`;
        const safeTitle = rawTitle || pack.title;
        setChildTitle(rawTitle);
        setNoteContext({
          docKey: safeKey.slice(0, 300),
          title: safeTitle.slice(0, 300),
          topic: pack.slug,
          topicTitle: pack.title,
          author: rawAuthor.slice(0, 160),
          url: rawUrl.startsWith('/') ? rawUrl : `/kb/${encodeURIComponent(pack.slug)}`
        });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [pack.slug, pack.title, pushThemeToIframe, setNoteContext, setDrawerOpen]);

  return (
    <div className="embed-shell">
      <div className="doc-toolbar">
        <div className="doc-toolbar-left">
          <button type="button" className="back-link" onClick={() => navigate('/')}>
            ← 返回书架
          </button>
          <span className="badge badge-app">交互应用</span>
          <strong style={{ fontSize: 14 }}>{pack.title}</strong>
          {childTitle && childTitle !== pack.title && (
            <span className="embed-child-title">· {childTitle}</span>
          )}
        </div>
        <div className="doc-toolbar-right">
          <button
            type="button"
            className="hub-btn hub-btn-sm"
            onClick={() => setReloadNonce((n) => n + 1)}
          >
            重载
          </button>
          <a
            className="hub-btn hub-btn-sm"
            href={iframeSrc}
            target="_blank"
            rel="noopener noreferrer"
          >
            新标签页打开 ↗
          </a>
        </div>
      </div>

      <iframe
        key={reloadNonce}
        ref={iframeRef}
        className="embed-frame"
        title={pack.title}
        src={iframeSrc}
        onLoad={pushThemeToIframe}
      />
    </div>
  );
}
