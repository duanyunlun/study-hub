export type NoteStatus = '' | '已读' | '重点收藏';
export type ThemeMode = 'light' | 'dark';
export type DocStatus = 'active' | 'archived';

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
  title: string;
  category: string;
  summary: string;
  tags: string[];
  content: string;
  pinned: boolean;
  wordCount: number;
  status: DocStatus;
  createdAtDisplay: string;
  updatedAtDisplay: string;
}

export interface UserPreferences {
  ownerId: string;
  theme: 'light' | 'dark' | 'system';
  pinnedSlugs: string[];
  recentKeys: string[];
  lastYuwenUid: string;
  lastYuwenGrade: string;
}

export interface CatalogItem {
  slug: string;
  title: string;
  category: string;
  summary: string;
  tags: string[];
  type: 'app' | 'markdown' | 'external';
  url: string;
  updated?: string;
  pinned?: boolean;
  order?: number;
  stats?: string;
}

export interface NoteContext {
  docKey: string;
  title: string;
  topic: string;
  topicTitle: string;
  author?: string;
  url: string;
}

export interface YuwenGradeMeta {
  id: string;
  stage: string;
  name: string;
  count: number;
}

export interface YuwenLesson {
  uid: string;
  workId: string;
  gradeId: string;
  stage: string;
  gradeName: string;
  catType: string;
  catLabel: string;
  idxInCat: number;
  title: string;
}

export interface YuwenWork {
  a?: string;
  t?: string;
  tr?: string;
  g?: Array<[string, string]>;
  bg?: string;
}

export interface ToastItem {
  id: string;
  message: string;
  kind: 'info' | 'ok' | 'err';
}
