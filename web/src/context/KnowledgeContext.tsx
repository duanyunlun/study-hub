import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from 'react';
import {
  onAuthStateChanged,
  onIdTokenChanged,
  type User
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe
} from 'firebase/firestore';
import {
  auth,
  db,
  formatUiError,
  handleFirestoreError,
  isPermissionDeniedError,
  OperationType,
  syncServerSession
} from '../lib/firebase';
import {
  cleanDocKey,
  countWords,
  docKeyToNoteId,
  generateDocId,
  makeExcerpt,
  normalizeNoteStatus,
  nowDisplay,
  parseTags,
  sanitizeNoteUrl
} from '../lib/helpers';
import type {
  CatalogItem,
  DocStatus,
  KnowledgeDoc,
  NoteContext,
  NoteStatus,
  StudyNote,
  ThemeMode,
  ToastItem,
  UserPreferences
} from '../lib/types';

export interface SaveNoteInput {
  docKey: string;
  title: string;
  topic: string;
  topicTitle: string;
  author?: string;
  status: NoteStatus;
  tags: string | string[];
  url: string;
  body: string;
}

export interface SaveDocInput {
  title: string;
  category: string;
  summary: string;
  tags: string | string[];
  content: string;
  pinned?: boolean;
  status?: DocStatus;
}

interface KnowledgeContextValue {
  user: User | null;
  authReady: boolean;
  accessDenied: boolean;
  authError: string;
  notesMap: Record<string, StudyNote>;
  notesList: StudyNote[];
  docsMap: Record<string, KnowledgeDoc>;
  docsList: KnowledgeDoc[];
  prefs: UserPreferences;
  catalog: CatalogItem[];
  theme: ThemeMode;
  setTheme: (next: ThemeMode) => void;
  drawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  noteContext: NoteContext | null;
  setNoteContext: (ctx: NoteContext | null) => void;
  accountModalOpen: boolean;
  setAccountModalOpen: (open: boolean) => void;
  commandOpen: boolean;
  setCommandOpen: (open: boolean) => void;
  toasts: ToastItem[];
  pushToast: (message: string, kind?: 'info' | 'ok' | 'err') => void;
  saveNote: (input: SaveNoteInput) => Promise<StudyNote>;
  deleteNote: (docKey: string) => Promise<void>;
  createDoc: (input: SaveDocInput) => Promise<KnowledgeDoc>;
  updateDocItem: (docId: string, patch: Partial<SaveDocInput>) => Promise<void>;
  deleteDocItem: (docId: string) => Promise<void>;
  togglePinCatalogSlug: (slug: string) => Promise<void>;
  recordRecentKey: (key: string) => void;
  saveYuwenProgress: (uid: string, gradeId: string) => void;
}

const DEFAULT_PREFS: UserPreferences = {
  ownerId: '',
  theme: 'light',
  pinnedSlugs: [],
  recentKeys: [],
  lastYuwenUid: '',
  lastYuwenGrade: ''
};

function readInitialTheme(): ThemeMode {
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'dark' || attr === 'light') return attr;
  try {
    const saved = localStorage.getItem('hub_theme') || localStorage.getItem('gd_yuwen_theme');
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore storage access errors
  }
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
    ? 'dark'
    : 'light';
}

const KnowledgeContext = createContext<KnowledgeContextValue | null>(null);

export function KnowledgeProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [authError, setAuthError] = useState('');

  const [notesMap, setNotesMap] = useState<Record<string, StudyNote>>({});
  const [docsMap, setDocsMap] = useState<Record<string, KnowledgeDoc>>({});
  const [prefs, setPrefs] = useState<UserPreferences>(DEFAULT_PREFS);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [theme, setThemeState] = useState<ThemeMode>(readInitialTheme);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [noteContext, setNoteContext] = useState<NoteContext | null>(null);
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const prefsExistsRef = useRef(false);
  const prefsRef = useRef<UserPreferences>(DEFAULT_PREFS);
  const lastSessionSyncRef = useRef(0);
  const yuwenTimerRef = useRef<number | null>(null);
  const recentTimerRef = useRef<number | null>(null);

  useEffect(() => {
    prefsRef.current = prefs;
  }, [prefs]);

  const pushToast = useCallback((message: string, kind: 'info' | 'ok' | 'err' = 'info') => {
    const id = String(Date.now()) + '-' + Math.random().toString(36).slice(2, 7);
    setToasts((prev) => [...prev.slice(-3), { id, message, kind }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3200);
  }, []);

  const applyThemeDom = useCallback((mode: ThemeMode) => {
    setThemeState(mode);
    document.documentElement.setAttribute('data-theme', mode);
    try {
      localStorage.setItem('hub_theme', mode);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const persistPreferences = useCallback(
    async (patch: Partial<UserPreferences>, activeUser?: User | null) => {
      const u = activeUser ?? auth.currentUser;
      if (!u || accessDenied) return;
      const cur = prefsRef.current;
      const next: UserPreferences = {
        ownerId: u.uid,
        theme: patch.theme ?? cur.theme ?? theme,
        pinnedSlugs: Array.from(new Set(patch.pinnedSlugs ?? cur.pinnedSlugs))
          .filter((s) => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.slice(0, 120))
          .slice(0, 100),
        recentKeys: Array.from(new Set(patch.recentKeys ?? cur.recentKeys))
          .filter((s) => typeof s === 'string' && s.trim().length > 0)
          .map((s) => s.slice(0, 240))
          .slice(0, 10),
        lastYuwenUid: (patch.lastYuwenUid ?? cur.lastYuwenUid ?? '').slice(0, 200),
        lastYuwenGrade: (patch.lastYuwenGrade ?? cur.lastYuwenGrade ?? '').slice(0, 20)
      };

      // Guard joined sizes to match firestore.rules strictly
      while (next.pinnedSlugs.join(',').length > 4000) next.pinnedSlugs.pop();
      while (next.recentKeys.join(',').length > 2500) next.recentKeys.pop();

      setPrefs(next);
      prefsRef.current = next;

      const ref = doc(db, 'preferences', u.uid);
      const path = `preferences/${u.uid}`;
      try {
        if (prefsExistsRef.current) {
          await updateDoc(ref, {
            theme: next.theme,
            pinnedSlugs: next.pinnedSlugs,
            recentKeys: next.recentKeys,
            lastYuwenUid: next.lastYuwenUid,
            lastYuwenGrade: next.lastYuwenGrade,
            updatedAt: serverTimestamp()
          });
        } else {
          await setDoc(ref, {
            ownerId: u.uid,
            theme: next.theme,
            pinnedSlugs: next.pinnedSlugs,
            recentKeys: next.recentKeys,
            lastYuwenUid: next.lastYuwenUid,
            lastYuwenGrade: next.lastYuwenGrade,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp()
          });
          prefsExistsRef.current = true;
        }
      } catch (err) {
        try {
          handleFirestoreError(
            err,
            prefsExistsRef.current ? OperationType.UPDATE : OperationType.CREATE,
            path
          );
        } catch {
          // Swallow background preference sync errors
        }
      }
    },
    [accessDenied, theme]
  );

  const setTheme = useCallback(
    (next: ThemeMode) => {
      applyThemeDom(next);
      void persistPreferences({ theme: next });
    },
    [applyThemeDom, persistPreferences]
  );

  const togglePinCatalogSlug = useCallback(
    async (slug: string) => {
      const cur = prefsRef.current.pinnedSlugs;
      const next = cur.includes(slug) ? cur.filter((s) => s !== slug) : [slug, ...cur];
      await persistPreferences({ pinnedSlugs: next });
    },
    [persistPreferences]
  );

  const recordRecentKey = useCallback(
    (key: string) => {
      const clean = key.trim().slice(0, 240);
      if (!clean) return;
      const cur = prefsRef.current.recentKeys;
      if (cur[0] === clean) return;
      const next = [clean, ...cur.filter((k) => k !== clean)].slice(0, 10);
      setPrefs((prev) => ({ ...prev, recentKeys: next }));
      prefsRef.current = { ...prefsRef.current, recentKeys: next };
      if (recentTimerRef.current) window.clearTimeout(recentTimerRef.current);
      recentTimerRef.current = window.setTimeout(() => {
        void persistPreferences({ recentKeys: next });
      }, 900);
    },
    [persistPreferences]
  );

  const saveYuwenProgress = useCallback(
    (uid: string, gradeId: string) => {
      const cleanUid = uid.slice(0, 200);
      const cleanGrade = gradeId.slice(0, 20);
      if (
        prefsRef.current.lastYuwenUid === cleanUid &&
        prefsRef.current.lastYuwenGrade === cleanGrade
      ) {
        return;
      }
      if (yuwenTimerRef.current) window.clearTimeout(yuwenTimerRef.current);
      yuwenTimerRef.current = window.setTimeout(() => {
        void persistPreferences({ lastYuwenUid: cleanUid, lastYuwenGrade: cleanGrade });
      }, 1500);
    },
    [persistPreferences]
  );

  // Load static catalog.json once on mount
  useEffect(() => {
    let active = true;
    fetch('/catalog.json', { credentials: 'same-origin' })
      .then((r) => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then((data: { items?: CatalogItem[] }) => {
        if (active && Array.isArray(data.items)) {
          setCatalog(data.items);
        }
      })
      .catch(() => {
        // Non-fatal; bookshelf still shows cloud docs
      });
    return () => {
      active = false;
    };
  }, []);

  // Keep server HttpOnly session cookie refreshed
  useEffect(() => {
    const unsubToken = onIdTokenChanged(auth, (u) => {
      if (u) {
        void syncServerSession(u, false).then((ok) => {
          if (ok) lastSessionSyncRef.current = Date.now();
        });
      }
    });
    const timer = window.setInterval(() => {
      if (auth.currentUser) {
        void syncServerSession(auth.currentUser, true).then((ok) => {
          if (ok) lastSessionSyncRef.current = Date.now();
        });
      }
    }, 45 * 60 * 1000);
    const onVis = () => {
      if (
        document.visibilityState === 'visible' &&
        auth.currentUser &&
        Date.now() - lastSessionSyncRef.current > 40 * 60 * 1000
      ) {
        void syncServerSession(auth.currentUser, true).then((ok) => {
          if (ok) lastSessionSyncRef.current = Date.now();
        });
      }
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      unsubToken();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Global keyboard shortcut: Ctrl+K / Cmd+K for quick search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Single persistent Auth + Firestore real-time listeners
  useEffect(() => {
    let unsubNotes: Unsubscribe | null = null;
    let unsubDocs: Unsubscribe | null = null;
    let unsubPrefs: Unsubscribe | null = null;

    const cleanupListeners = () => {
      unsubNotes?.();
      unsubDocs?.();
      unsubPrefs?.();
      unsubNotes = null;
      unsubDocs = null;
      unsubPrefs = null;
    };

    const unsubAuth = onAuthStateChanged(auth, (u) => {
      cleanupListeners();
      setUser(u);
      setAuthReady(true);
      setAccessDenied(false);
      setAuthError('');
      setNotesMap({});
      setDocsMap({});
      prefsExistsRef.current = false;

      if (!u) {
        void fetch('/api/auth/logout', {
          method: 'POST',
          headers: { 'X-Requested-With': 'StudyHub' },
          credentials: 'same-origin',
          cache: 'no-store'
        }).catch(() => {});
        if (window.location.pathname !== '/login' && window.location.pathname !== '/login/') {
          const next = encodeURIComponent(window.location.pathname + window.location.search);
          window.location.replace('/login?next=' + next);
        }
        return;
      }

      const handleDenied = (err: unknown, op: OperationType, path: string) => {
        try {
          handleFirestoreError(err, op, path);
        } catch {
          // Logged above
        }
        if (isPermissionDeniedError(err)) {
          setAccessDenied(true);
          setAuthError('当前 Google 账号无权访问此私人知识库，请切换为本人账号。');
        } else {
          setAuthError(formatUiError(err));
        }
      };

      unsubNotes = onSnapshot(
        query(collection(db, 'notes'), where('ownerId', '==', u.uid)),
        (snap) => {
          const next: Record<string, StudyNote> = {};
          snap.forEach((d) => {
            const data = d.data();
            if (typeof data.docKey !== 'string') return;
            next[data.docKey] = {
              id: d.id,
              ownerId: String(data.ownerId || ''),
              docKey: data.docKey,
              title: String(data.title || data.docKey),
              topic: String(data.topic || 'general'),
              topicTitle: String(data.topicTitle || ''),
              author: String(data.author || ''),
              status: normalizeNoteStatus(String(data.status || '')),
              tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
              url: String(data.url || ''),
              body: String(data.body || ''),
              excerpt: String(data.excerpt || ''),
              updatedAtDisplay: String(data.updatedAtDisplay || '')
            };
          });
          setNotesMap(next);
          setAccessDenied(false);
          setAuthError('');
        },
        (err) => handleDenied(err, OperationType.LIST, 'notes')
      );

      unsubDocs = onSnapshot(
        query(collection(db, 'documents'), where('ownerId', '==', u.uid)),
        (snap) => {
          const next: Record<string, KnowledgeDoc> = {};
          snap.forEach((d) => {
            const data = d.data();
            next[d.id] = {
              id: d.id,
              ownerId: String(data.ownerId || ''),
              title: String(data.title || '未命名笔记'),
              category: String(data.category || '个人笔记'),
              summary: String(data.summary || ''),
              tags: Array.isArray(data.tags) ? data.tags.map(String) : [],
              content: String(data.content || ''),
              pinned: Boolean(data.pinned),
              wordCount: typeof data.wordCount === 'number' ? data.wordCount : 0,
              status: data.status === 'archived' ? 'archived' : 'active',
              createdAtDisplay: String(data.createdAtDisplay || ''),
              updatedAtDisplay: String(data.updatedAtDisplay || '')
            };
          });
          setDocsMap(next);
        },
        (err) => handleDenied(err, OperationType.LIST, 'documents')
      );

      unsubPrefs = onSnapshot(
        doc(db, 'preferences', u.uid),
        (snap) => {
          prefsExistsRef.current = snap.exists();
          if (!snap.exists()) return;
          const data = snap.data();
          const loaded: UserPreferences = {
            ownerId: u.uid,
            theme:
              data.theme === 'dark' || data.theme === 'light' || data.theme === 'system'
                ? data.theme
                : 'light',
            pinnedSlugs: Array.isArray(data.pinnedSlugs) ? data.pinnedSlugs.map(String) : [],
            recentKeys: Array.isArray(data.recentKeys) ? data.recentKeys.map(String) : [],
            lastYuwenUid: String(data.lastYuwenUid || ''),
            lastYuwenGrade: String(data.lastYuwenGrade || '')
          };
          setPrefs(loaded);
          prefsRef.current = loaded;
          if (loaded.theme === 'dark' || loaded.theme === 'light') {
            applyThemeDom(loaded.theme);
          }
        },
        (err) => handleDenied(err, OperationType.GET, `preferences/${u.uid}`)
      );
    });

    return () => {
      unsubAuth();
      cleanupListeners();
      if (yuwenTimerRef.current) window.clearTimeout(yuwenTimerRef.current);
      if (recentTimerRef.current) window.clearTimeout(recentTimerRef.current);
    };
  }, [applyThemeDom]);

  const saveNote = useCallback(async (input: SaveNoteInput): Promise<StudyNote> => {
    const u = auth.currentUser;
    if (!u) throw new Error('尚未登录');
    const docKey = cleanDocKey(input.docKey);
    const noteId = docKeyToNoteId(docKey);
    const title = (String(input.title || '').trim() || docKey).slice(0, 300);
    const topic = (String(input.topic || '').trim() || 'general').slice(0, 100);
    const topicTitle = String(input.topicTitle || '').trim().slice(0, 120);
    const author = String(input.author || '').trim().slice(0, 160);
    const status = normalizeNoteStatus(input.status);
    const tags = parseTags(input.tags);
    const url = sanitizeNoteUrl(input.url);
    const body = String(input.body || '').replace(/\r\n/g, '\n').trim().slice(0, 50000);
    const excerpt = makeExcerpt(body);
    const updatedAtDisplay = nowDisplay().slice(0, 40);

    const ref = doc(db, 'notes', noteId);
    const path = `notes/${noteId}`;

    let exists = false;
    try {
      const snap = await getDoc(ref);
      exists = snap.exists();
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, path);
    }

    if (exists) {
      try {
        await updateDoc(ref, {
          title,
          topic,
          topicTitle,
          author,
          status,
          tags,
          url,
          body,
          excerpt,
          updatedAtDisplay,
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    } else {
      try {
        await setDoc(ref, {
          ownerId: u.uid,
          docKey,
          title,
          topic,
          topicTitle,
          author,
          status,
          tags,
          url,
          body,
          excerpt,
          updatedAtDisplay,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, path);
      }
    }

    return {
      id: noteId,
      ownerId: u.uid,
      docKey,
      title,
      topic,
      topicTitle,
      author,
      status,
      tags,
      url,
      body,
      excerpt,
      updatedAtDisplay
    };
  }, []);

  const deleteNote = useCallback(async (docKey: string): Promise<void> => {
    const noteId = docKeyToNoteId(docKey);
    const path = `notes/${noteId}`;
    try {
      await deleteDoc(doc(db, 'notes', noteId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }, []);

  const createDoc = useCallback(async (input: SaveDocInput): Promise<KnowledgeDoc> => {
    const u = auth.currentUser;
    if (!u) throw new Error('尚未登录');
    const id = generateDocId();
    const title = (String(input.title || '').trim() || '未命名笔记').slice(0, 200);
    const category = (String(input.category || '').trim() || '个人笔记').slice(0, 60);
    const content = String(input.content || '').replace(/\r\n/g, '\n').slice(0, 150000);
    const rawSummary = String(input.summary || '').trim();
    const summary = (rawSummary || makeExcerpt(content, 120)).slice(0, 400);
    const tags = parseTags(input.tags);
    const pinned = Boolean(input.pinned);
    const status: DocStatus = input.status === 'archived' ? 'archived' : 'active';
    const wordCount = countWords(content);
    const stamp = nowDisplay().slice(0, 40);
    const path = `documents/${id}`;

    try {
      await setDoc(doc(db, 'documents', id), {
        ownerId: u.uid,
        title,
        category,
        summary,
        tags,
        content,
        pinned,
        wordCount,
        status,
        createdAtDisplay: stamp,
        updatedAtDisplay: stamp,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    }

    return {
      id,
      ownerId: u.uid,
      title,
      category,
      summary,
      tags,
      content,
      pinned,
      wordCount,
      status,
      createdAtDisplay: stamp,
      updatedAtDisplay: stamp
    };
  }, []);

  const updateDocItem = useCallback(
    async (docId: string, patch: Partial<SaveDocInput>): Promise<void> => {
      const existing = docsMap[docId];
      if (!existing) throw new Error('笔记不存在');
      const title = ((patch.title ?? existing.title).trim() || '未命名笔记').slice(0, 200);
      const category = ((patch.category ?? existing.category).trim() || '个人笔记').slice(0, 60);
      const content = String(patch.content ?? existing.content).replace(/\r\n/g, '\n').slice(0, 150000);
      const rawSummary = patch.summary !== undefined ? String(patch.summary).trim() : existing.summary;
      const summary = (rawSummary || makeExcerpt(content, 120)).slice(0, 400);
      const tags = patch.tags !== undefined ? parseTags(patch.tags) : parseTags(existing.tags);
      const pinned = patch.pinned !== undefined ? Boolean(patch.pinned) : existing.pinned;
      const status: DocStatus = (patch.status ?? existing.status) === 'archived' ? 'archived' : 'active';
      const wordCount = countWords(content);
      const updatedAtDisplay = nowDisplay().slice(0, 40);
      const path = `documents/${docId}`;

      try {
        await updateDoc(doc(db, 'documents', docId), {
          title,
          category,
          summary,
          tags,
          content,
          pinned,
          wordCount,
          status,
          updatedAtDisplay,
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, path);
      }
    },
    [docsMap]
  );

  const deleteDocItem = useCallback(async (docId: string): Promise<void> => {
    const path = `documents/${docId}`;
    try {
      await deleteDoc(doc(db, 'documents', docId));
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, path);
    }
  }, []);

  const notesList = useMemo(
    () =>
      Object.values(notesMap).sort((a, b) =>
        String(b.updatedAtDisplay || '').localeCompare(String(a.updatedAtDisplay || ''))
      ),
    [notesMap]
  );

  const docsList = useMemo(
    () =>
      Object.values(docsMap).sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return String(b.updatedAtDisplay || '').localeCompare(String(a.updatedAtDisplay || ''));
      }),
    [docsMap]
  );

  const value: KnowledgeContextValue = {
    user,
    authReady,
    accessDenied,
    authError,
    notesMap,
    notesList,
    docsMap,
    docsList,
    prefs,
    catalog,
    theme,
    setTheme,
    drawerOpen,
    setDrawerOpen,
    noteContext,
    setNoteContext,
    accountModalOpen,
    setAccountModalOpen,
    commandOpen,
    setCommandOpen,
    toasts,
    pushToast,
    saveNote,
    deleteNote,
    createDoc,
    updateDocItem,
    deleteDocItem,
    togglePinCatalogSlug,
    recordRecentKey,
    saveYuwenProgress
  };

  return <KnowledgeContext.Provider value={value}>{children}</KnowledgeContext.Provider>;
}

export function useKnowledge(): KnowledgeContextValue {
  const ctx = useContext(KnowledgeContext);
  if (!ctx) throw new Error('useKnowledge must be used within KnowledgeProvider');
  return ctx;
}
