import { useEffect, useState } from 'react';
import { useKnowledge } from '../context/KnowledgeContext';
import {
  formatUiError,
  getStandaloneUrl,
  isEmbeddedFrame,
  POPUP_FALLBACK_CODES,
  signInWithGoogle,
  signOutAndRedirect
} from '../lib/firebase';

export function AccountModal() {
  const {
    user,
    accessDenied,
    accountModalOpen,
    setAccountModalOpen,
    pushToast
  } = useKnowledge();

  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [showFallback, setShowFallback] = useState(false);

  useEffect(() => {
    if (!accountModalOpen) return;
    setMsg('');
    setShowFallback(isEmbeddedFrame());
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAccountModalOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [accountModalOpen, setAccountModalOpen]);

  if (!accountModalOpen) return null;

  const handleSwitchAccount = async () => {
    setBusy(true);
    setMsg('');
    try {
      await signInWithGoogle(true);
      pushToast('已切换账号', 'ok');
      setAccountModalOpen(false);
    } catch (err) {
      setMsg(formatUiError(err));
      const code =
        typeof err === 'object' && err && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (POPUP_FALLBACK_CODES.has(code)) setShowFallback(true);
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    setBusy(true);
    try {
      await signOutAndRedirect();
    } catch (err) {
      setMsg(formatUiError(err));
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="云端账号与同步"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAccountModalOpen(false);
      }}
    >
      <div className="modal-card">
        <h3>云端账号与同步</h3>
        <p className="modal-sub">
          个人知识库的笔记、感悟、收藏与阅读进度均实时同步至本人云端账号（仅本人账号可访问与读写）。
        </p>

        {user ? (
          <div className="modal-info-box">
            <div><strong>当前账号：</strong>{user.email || user.uid}</div>
            {user.displayName && <div><strong>昵称：</strong>{user.displayName}</div>}
            <div>
              <strong>同步状态：</strong>
              {accessDenied ? (
                <span style={{ color: 'var(--poe-fg)', fontWeight: 600 }}>无权访问此私人知识库</span>
              ) : (
                <span style={{ color: 'var(--lit-fg)', fontWeight: 600 }}>已连接 · 实时同步中</span>
              )}
            </div>
            {showFallback && (
              <div style={{ marginTop: 10 }}>
                <a
                  className="hub-btn hub-btn-sm"
                  href={getStandaloneUrl()}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  在新标签页中打开并登录 (Open in Browser to Sign In)
                </a>
              </div>
            )}
          </div>
        ) : null}

        {msg && <div className="snw-alert" role="alert" style={{ marginBottom: 12 }}>{msg}</div>}

        <div className="modal-foot">
          <button
            type="button"
            className="hub-btn hub-btn-danger hub-btn-sm"
            disabled={busy}
            onClick={handleSignOut}
          >
            退出登录
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="hub-btn hub-btn-sm"
              disabled={busy}
              onClick={handleSwitchAccount}
            >
              切换账号
            </button>
            <button
              type="button"
              className="hub-btn hub-btn-primary hub-btn-sm"
              onClick={() => setAccountModalOpen(false)}
            >
              完成
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
