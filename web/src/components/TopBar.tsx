import { useEffect, useRef } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';

interface TopBarProps {
  pathname: string;
  navigate: (to: string) => void;
}

export function TopBar({ pathname, navigate }: TopBarProps) {
  const {
    user,
    accessDenied,
    notesList,
    theme,
    setTheme,
    setAccountModalOpen,
    setCommandOpen,
    setCreatePackModalOpen
  } = useKnowledge();

  const headerRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty('--topbar-h', `${h}px`);
      }
    };
    syncHeight();
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(syncHeight);
      ro.observe(el);
    }
    window.addEventListener('resize', syncHeight);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', syncHeight);
    };
  }, []);

  const isYuwen = pathname.startsWith('/yuwen') || pathname.startsWith('/kb/gd-yuwen');
  const isNotes = pathname.startsWith('/notes');
  const isBookshelf = !isYuwen && !isNotes;
  const isOnline = Boolean(user && !accessDenied);

  return (
    <header className="topbar" ref={headerRef}>
      <div className="topbar-inner">
        <button type="button" className="brand-btn" onClick={() => navigate('/')}>
          <span className="brand-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z" />
              <path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z" />
            </svg>
          </span>
          <span className="brand-title">个人知识库</span>
        </button>

        <nav className="main-nav" aria-label="主导航">
          <button
            type="button"
            className={`nav-tab${isBookshelf ? ' active' : ''}`}
            onClick={() => navigate('/')}
          >
            知识库
          </button>
          <button
            type="button"
            className={`nav-tab${isYuwen ? ' active' : ''}`}
            onClick={() => navigate('/kb/gd-yuwen')}
          >
            语文全集
          </button>
          <button
            type="button"
            className={`nav-tab${isNotes ? ' active' : ''}`}
            onClick={() => navigate('/notes')}
          >
            <span>感悟集</span>
            <span className="nav-count">{notesList.length}</span>
          </button>
        </nav>

        <div className="topbar-right">
          <button
            type="button"
            className="cmd-trigger"
            id="btn-cmd-search"
            onClick={() => setCommandOpen(true)}
            title="快速搜索（Ctrl+K）"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="8" />
              <path d="m21 21-4.3-4.3" />
            </svg>
            <span className="cmd-label-long">全局搜索</span>
            <span className="kbd">Ctrl K</span>
          </button>

          <button
            type="button"
            className="hub-btn hub-btn-sm mobile-hide-btn"
            id="btn-new-pack-top"
            onClick={() => setCreatePackModalOpen(true)}
          >
            + 知识库
          </button>

          <button
            type="button"
            className="hub-btn hub-btn-primary hub-btn-sm"
            id="btn-new-doc-top"
            onClick={() => navigate('/docs/new')}
          >
            + 笔记
          </button>

          <div className="theme-switch" role="group" aria-label="主题切换">
            <button
              type="button"
              className={`theme-btn${theme === 'light' ? ' active' : ''}`}
              onClick={() => setTheme('light')}
            >
              浅色
            </button>
            <button
              type="button"
              className={`theme-btn${theme === 'dark' ? ' active' : ''}`}
              onClick={() => setTheme('dark')}
            >
              深色
            </button>
          </div>

          <button
            type="button"
            className="hub-btn hub-btn-sm theme-toggle-compact"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label={theme === 'dark' ? '切换到浅色模式' : '切换到深色模式'}
            title={theme === 'dark' ? '切换到浅色' : '切换到深色'}
          >
            {theme === 'dark' ? '浅' : '深'}
          </button>

          <button
            type="button"
            className="hub-btn hub-btn-ghost hub-btn-sm"
            id="btn-account-top"
            onClick={() => setAccountModalOpen(true)}
            title={isOnline ? '已登录云端同步' : '账号状态'}
          >
            <span className={`sync-dot${isOnline ? ' on' : ''}`} />
            <span className="cmd-label-long">云端账号</span>
          </button>
        </div>
      </div>
    </header>
  );
}
