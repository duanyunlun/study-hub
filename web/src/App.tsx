import { useCallback, useEffect, useState } from 'react';
import { AccountModal } from './components/AccountModal';
import { CommandPalette } from './components/CommandPalette';
import { NotesDrawer } from './components/NotesDrawer';
import { ToastHost } from './components/ToastHost';
import { TopBar } from './components/TopBar';
import { KnowledgeProvider, useKnowledge } from './context/KnowledgeContext';
import { BookshelfPage } from './pages/BookshelfPage';
import { DocWorkspacePage } from './pages/DocWorkspacePage';
import { NotesHubPage } from './pages/NotesHubPage';
import { StaticMarkdownPage } from './pages/StaticMarkdownPage';
import { YuwenReaderPage } from './pages/YuwenReaderPage';

function AppShell() {
  const { authReady, user, accessDenied, authError, setAccountModalOpen } = useKnowledge();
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
    page = <YuwenReaderPage search={loc.search} />;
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
