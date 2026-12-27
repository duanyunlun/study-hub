import { useCallback, useEffect, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { CommandPalette } from './components/CommandPalette';
import { CreatePackModal } from './components/CreatePackModal';
import { NotesDrawer } from './components/NotesDrawer';
import { ToastHost } from './components/ToastHost';
import { TopBar } from './components/TopBar';
import { KnowledgeProvider, useKnowledge } from './context/KnowledgeContext';
import { AnthologyPage } from './pages/AnthologyPage';
import { BookshelfPage } from './pages/BookshelfPage';
import { CorpusReaderPage } from './pages/CorpusReaderPage';
import { DocWorkspacePage } from './pages/DocWorkspacePage';
import { EmbedAppPage } from './pages/EmbedAppPage';
import { NotesHubPage } from './pages/NotesHubPage';
import { StaticMarkdownPage } from './pages/StaticMarkdownPage';

function AppShell() {
  const { authReady, user, accessDenied, authError, packsMap, setAccountModalOpen } = useKnowledge();
  const [loc, setLoc] = useState(() => ({
    pathname: window.location.pathname,
    search: window.location.search
  }));

  useEffect(() => {
    const onPop = () => {
      setLoc({ pathname: window.location.pathname, search: window.location.search });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string, replace = false) => {
    const target = new URL(to, window.location.origin);
    if (replace) {
      window.history.replaceState({}, '', target.pathname + target.search);
    } else {
      window.history.pushState({}, '', target.pathname + target.search);
    }
    setLoc({ pathname: target.pathname, search: target.search });
    window.scrollTo({ top: 0 });
  }, []);

  if (!authReady) {
    return (
      <div className="app-shell">
        <div className="state-center">正在初始化个人知识库…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="app-shell">
        <div className="state-center">正在跳转至登录页面…</div>
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="app-shell">
        <TopBar pathname={loc.pathname} navigate={navigate} />
        <main className="page-main">
          <div className="empty-box">
            <p>{authError || '当前 Google 账号无权访问此私人知识库。'}</p>
            <button
              type="button"
              className="hub-btn hub-btn-primary hub-btn-sm"
              onClick={() => setAccountModalOpen(true)}
            >
              切换账号
            </button>
          </div>
        </main>
        <AccountModal />
      </div>
    );
  }

  const p = loc.pathname.replace(/\/+$/, '') || '/';
  let page = <BookshelfPage navigate={navigate} />;

  if (p === '/yuwen') {
    const yuwenPack = packsMap['gd-yuwen'];
    page = yuwenPack ? (
      <CorpusReaderPage pack={yuwenPack} search={loc.search} navigate={navigate} />
    ) : (
      <div className="state-center">正在加载知识库索引…</div>
    );
  } else if (p.startsWith('/kb/')) {
    const slug = decodeURIComponent(p.slice('/kb/'.length));
    const pack = packsMap[slug];
    if (!pack) {
      page = (
        <main className="page-main">
          <div className="empty-box">
            <p>未找到知识库「{slug}」（可能正在同步云端数据或已被移除）。</p>
            <button
              type="button"
              className="hub-btn hub-btn-primary hub-btn-sm"
              onClick={() => navigate('/')}
            >
              返回知识库书架
            </button>
          </div>
        </main>
      );
    } else if (pack.engine === 'corpus') {
      page = <CorpusReaderPage pack={pack} search={loc.search} navigate={navigate} />;
    } else if (pack.engine === 'anthology') {
      page = <AnthologyPage pack={pack} search={loc.search} navigate={navigate} />;
    } else if (pack.engine === 'markdown') {
      page = <StaticMarkdownPage pack={pack} search={loc.search} navigate={navigate} />;
    } else if (pack.engine === 'embed') {
      page = <EmbedAppPage pack={pack} search={loc.search} navigate={navigate} />;
    } else {
      page = (
        <main className="page-main">
          <div className="empty-box">
            <p>《{pack.title}》是外部资料链接。</p>
            <a
              className="hub-btn hub-btn-primary hub-btn-sm"
              href={pack.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              在新标签页打开 ↗
            </a>
          </div>
        </main>
      );
    }
  } else if (p === '/notes') {
    page = <NotesHubPage navigate={navigate} />;
  } else if (p === '/read') {
    page = <StaticMarkdownPage search={loc.search} navigate={navigate} />;
  } else if (p === '/docs/new') {
    page = <DocWorkspacePage docId="new" navigate={navigate} />;
  } else if (p.startsWith('/docs/')) {
    const id = decodeURIComponent(p.slice('/docs/'.length));
    page = <DocWorkspacePage docId={id} navigate={navigate} />;
  }

  return (
    <div className="app-shell">
      <TopBar pathname={p} navigate={navigate} />
      {page}
      <NotesDrawer navigate={navigate} />
      <CommandPalette navigate={navigate} />
      <CreatePackModal navigate={navigate} />
      <AccountModal />
      <ToastHost />
    </div>
  );
}

export function App() {
  return (
    <KnowledgeProvider>
      <AppShell />
    </KnowledgeProvider>
  );
}
