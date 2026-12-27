/* 私有访问门禁登录逻辑（仅允许本人 Google 账号换取服务端 HttpOnly 会话 Cookie） */
import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

(function () {
  const app = initializeApp(firebaseConfig);
  const auth = getAuth(app);

  if (window.HubShell) {
    window.HubShell.bindThemeSwitch('theme-switch');
  }

  const signInBtn = document.getElementById('btn-google-signin');
  const msgEl = document.getElementById('login-msg');
  const fallbackEl = document.getElementById('standalone-fallback');

  let forceSelectAccount = false;
  let busy = false;
  let handledInitialAuto = false;

  const POPUP_FALLBACK_CODES = new Set([
    'auth/popup-blocked',
    'auth/popup-closed-by-user',
    'auth/cancelled-popup-request',
    'auth/unauthorized-domain'
  ]);

  function isEmbeddedFrame() {
    try {
      return window.self !== window.top;
    } catch (_) {
      return true;
    }
  }

  function getStandaloneUrl() {
    const u = new URL(window.location.href);
    if (u.hostname === '127.0.0.1') {
      u.hostname = 'localhost';
    }
    return u.toString();
  }

  function getNextPath() {
    try {
      const params = new URLSearchParams(window.location.search);
      const raw = String(params.get('next') || '').trim();
      if (!raw || !raw.startsWith('/') || raw.startsWith('//')) return '/';
      if (raw.includes('\\') || /[\r\n]/.test(raw)) return '/';
      if (raw === '/login' || raw === '/login/' || raw.startsWith('/login?')) return '/';
      return raw;
    } catch (_) {
      return '/';
    }
  }

  function setMessage(text, cls, isAlert) {
    if (!msgEl) return;
    msgEl.className = 'login-msg' + (cls ? ' ' + cls : '');
    msgEl.textContent = text || '';
    if (isAlert) msgEl.setAttribute('role', 'alert');
    else msgEl.removeAttribute('role');
  }

  function showStandaloneFallback(reasonText) {
    if (!fallbackEl) return;
    fallbackEl.innerHTML = '';
    if (reasonText) {
      const note = document.createElement('div');
      note.className = 'standalone-note';
      note.textContent = reasonText;
      fallbackEl.appendChild(note);
    }
    const link = document.createElement('a');
    link.className = 'hub-btn hub-btn-sm';
    link.href = getStandaloneUrl();
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = '在新标签页中打开并登录 (Open in Browser to Sign In)';
    fallbackEl.appendChild(link);
  }

  function setButtonState(disabled, label) {
    if (!signInBtn) return;
    signInBtn.disabled = Boolean(disabled);
    signInBtn.textContent = label;
  }

  function formatAuthError(err) {
    if (!err) return '登录失败，请重试。';
    if (err.code === 'auth/popup-blocked') {
      return '登录弹窗被浏览器拦截，请允许弹窗或点击下方按钮在新标签页打开。';
    }
    if (err.code === 'auth/popup-closed-by-user') {
      return '登录窗口已关闭，未完成登录。';
    }
    if (err.code === 'auth/cancelled-popup-request') {
      return '登录请求已取消，请重试。';
    }
    if (err.code === 'auth/unauthorized-domain') {
      return '当前访问域名尚未完成授权，请稍候约 1 分钟后刷新重试。';
    }
    return String(err.message || err);
  }

  async function exchangeSession(user) {
    const idToken = await user.getIdToken(true);
    const resp = await fetch('/api/auth/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'StudyHub'
      },
      body: JSON.stringify({ idToken }),
      credentials: 'same-origin',
      cache: 'no-store'
    });

    if (resp.ok) {
      setMessage('验证通过，正在进入资料库…', 'ok', false);
      window.location.replace(getNextPath());
      return true;
    }

    let serverError = '登录验证失败，请重试。';
    try {
      const data = await resp.json();
      if (data && data.error) serverError = data.error;
    } catch (_) {}

    if (resp.status === 403) {
      const attemptedEmail = user.email || '未知账号';
      forceSelectAccount = true;
      await signOut(auth).catch(() => {});
      setMessage('当前登录账号（' + attemptedEmail + '）无访问权限，仅限本人 Google 账号登录。', 'err', true);
      setButtonState(false, '使用其他 Google 账号登录');
      return false;
    }

    await signOut(auth).catch(() => {});
    throw new Error(serverError);
  }

  async function handleSignInClick() {
    if (busy) return;

    const standalone = new URL(window.location.href);
    if (standalone.hostname === '127.0.0.1') {
      standalone.hostname = 'localhost';
      window.location.replace(standalone.toString());
      return;
    }

    busy = true;
    setButtonState(true, '正在打开 Google 登录…');
    setMessage('', '', false);

    try {
      const provider = new GoogleAuthProvider();
      if (forceSelectAccount) {
        provider.setCustomParameters({ prompt: 'select_account' });
      }
      const cred = await signInWithPopup(auth, provider);
      setButtonState(true, '正在验证本人账号…');
      await exchangeSession(cred.user);
    } catch (err) {
      setMessage(formatAuthError(err), 'err', true);
      if (err && POPUP_FALLBACK_CODES.has(err.code)) {
        showStandaloneFallback('若无法弹出登录窗口，请在新标签页打开后重试。');
      }
      setButtonState(false, forceSelectAccount ? '使用其他 Google 账号登录' : '使用 Google 账号登录');
    } finally {
      busy = false;
    }
  }

  if (signInBtn) {
    signInBtn.addEventListener('click', handleSignInClick);
  }

  const initParams = new URLSearchParams(window.location.search);
  if (initParams.get('reason') === 'unauthorized') {
    forceSelectAccount = true;
    setMessage('当前账号无访问权限，请切换为本人 Google 账号登录。', 'err', true);
  }
  if (isEmbeddedFrame()) {
    showStandaloneFallback('检测到当前处于嵌入预览窗口，如无法弹出登录框请在新标签页打开。');
  }

  onAuthStateChanged(auth, async (user) => {
    if (handledInitialAuto) return;
    handledInitialAuto = true;

    if (user) {
      busy = true;
      setButtonState(true, '正在验证本人账号…');
      setMessage('正在验证本人账号…', '', false);
      try {
        await exchangeSession(user);
      } catch (err) {
        setMessage(formatAuthError(err), 'err', true);
        setButtonState(false, forceSelectAccount ? '使用其他 Google 账号登录' : '使用 Google 账号登录');
      } finally {
        busy = false;
      }
      return;
    }

    setButtonState(false, forceSelectAccount ? '使用其他 Google 账号登录' : '使用 Google 账号登录');
  });
})();
