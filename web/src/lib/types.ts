export type NoteStatus = '' | '已读' | '重点收藏';
export type ThemeMode = 'light' | 'dark';
export type DocStatus = 'active' | 'archived';
export type PackEngine = 'corpus' | 'anthology' | 'markdown' | 'embed' | 'external';
export type PackSource = 'static' | 'cloud';

export interface StudyNote {
  id: string;
  ownerId: string;
  docKey: string;
  title: string;
  topic: string;
  topicTitle: string;
  author: string;
  status: NoteStatus;
  tags: string[];
  url: string;
  body: string;
  excerpt: string;
  updatedAtDisplay: string;
}

export interface KnowledgeDoc {
  id: string;
  ownerId: string;
  collectionId: string;
  title: string;
  category: string;
  author: string;
  group: string;
  source: string;
  order: number;
  summary: string;
  tags: string[];
  content: string;
  pinned: boolean;
  wordCount: number;
  status: DocStatus;
  createdAtDisplay: string;
  updatedAtDisplay: string;
}

export interface KnowledgeCollection {
  id: string;
  ownerId: string;
  title: string;
  category: string;
  summary: string;
  defaultAuthor: string;
  tags: string[];
  pinned: boolean;
  status: DocStatus;
  createdAtDisplay: string;
  updatedAtDisplay: string;
}

export interface CorpusEngineConfig {
  format?: 'curriculum-sharded' | string;
  autoPreload?: boolean;
  wrapTitleBookMarks?: boolean;
  allGroupsLabel?: string;
  unitLabel?: string;
  supplementLabel?: string;
  supplementGroupName?: string;
  searchPlaceholder?: string;
  authorFallback?: string;
  categories?: Array<[string, string]>;
  classicalCategories?: string[];
  centerPoetryCategories?: string[];
  sections?: {
    paneTitle?: string;
    translation?: string;
    gloss?: string;
    glossModern?: string;
    background?: string;
    empty?: string;
  };
}

export interface CatalogItem {
  slug: string;
  title: string;
  category: string;
  summary: string;
  tags: string[];
  type: 'app' | 'markdown' | 'external';
  engine?: PackEngine;
  url: string;
  entryPath?: string;
  dataBase?: string;
  corpus?: CorpusEngineConfig;
  updated?: string;
  pinned?: boolean;
  order?: number;
  stats?: string;
}

export interface KnowledgePack {
  id: string;
  slug: string;
  title: string;
  category: string;
  summary: string;
  tags: string[];
  source: PackSource;
  engine: PackEngine;
  url: string;
  entryPath?: string;
  dataBase?: string;
  corpusConfig?: CorpusEngineConfig;
  defaultAuthor?: string;
  pinned: boolean;
  status: DocStatus;
  order: number;
  updated: string;
  stats: string;
  articleCount?: number;
  authorCount?: number;
}

export interface StaticAnthologyItem {
  id: string;
  title: string;
  author?: string;
  group?: string;
  source?: string;
  tags?: string[];
  summary?: string;
  body?: string;
  file?: string;
  order?: number;
  updated?: string;
}

export interface StaticAnthologyIndex {
  title?: string;
  items: StaticAnthologyItem[];
}

export interface UserPreferences {
  ownerId: string;
  theme: 'light' | 'dark' | 'system';
  pinnedSlugs: string[];
  recentKeys: string[];
  lastYuwenUid: string;
  lastYuwenGrade: string;
}

export interface NoteContext {
  docKey: string;
  title: string;
  topic: string;
  topicTitle: string;
  author?: string;
  url: string;
}

export interface CorpusGroupMeta {
  id: string;
  stage: string;
  name: string;
  count: number;
}

export interface CorpusItem {
  uid: string;
  workId: string;
  groupId: string;
  stage: string;
  groupName: string;
  catType: string;
  catLabel: string;
  idxInCat: number;
  title: string;
}

export interface CorpusWork {
  a?: string;
  t?: string;
  tr?: string;
  g?: Array<[string, string]>;
  bg?: string;
}

export interface CorpusIndexSummary {
  allItems: CorpusItem[];
  supplementItems: CorpusItem[];
  groupMeta: CorpusGroupMeta[];
  workMeta: Record<string, [string, ...string[]]>;
}

export interface LoadedCorpusEntry {
  packSlug: string;
  packTitle: string;
  docKey: string;
  uid: string;
  workId: string;
  title: string;
  author: string;
  groupName: string;
  url: string;
}

export interface WikiLinkTarget {
  docKey: string;
  title: string;
  label: string;
  kind: 'pack' | 'doc' | 'article' | 'corpus' | 'note';
  subtitle: string;
  url: string;
}

export interface BacklinkHit {
  sourceKind: 'doc' | 'article' | 'note';
  title: string;
  subtitle: string;
  snippet: string;
  url: string;
  docKey: string;
}

export interface ToastItem {
  id: string;
  message: string;
  kind: 'info' | 'ok' | 'err';
}
