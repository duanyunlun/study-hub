import { useEffect, useRef, useState, type ChangeEvent, type InputHTMLAttributes } from 'react';
import { useKnowledge, type SaveDocInput } from '../context/KnowledgeContext';
import { formatUiError } from '../lib/firebase';
import { clampOrder, parseFrontmatterMarkdown, parseTags } from '../lib/helpers';

interface CreatePackModalProps {
  navigate: (to: string) => void;
}

const DEFAULT_PACK_CATEGORIES = ['文集与专栏', '作者文选', '读书体系', '人文历史', '技术笔记'];

const DIR_INPUT_ATTRS = {
  webkitdirectory: '',
  directory: ''
} as InputHTMLAttributes<HTMLInputElement>;

interface StagedImportArticle {
  title: string;
  author: string;
  group: string;
  source: string;
  summary: string;
  tags: string[];
  order: number;
  content: string;
}

async function parseMarkdownFilesToArticles(
  files: FileList,
  defaults: { author: string; category: string }
): Promise<StagedImportArticle[]> {
  const out: StagedImportArticle[] = [];
  const sorted = Array.from(files)
    .filter((f) => /\.(md|markdown|txt)$/i.test(f.name))
    .sort((a, b) => {
      const pa = (a as File & { webkitRelativePath?: string }).webkitRelativePath || a.name;
      const pb = (b as File & { webkitRelativePath?: string }).webkitRelativePath || b.name;
      return pa.localeCompare(pb, 'zh-CN');
    });

  for (let i = 0; i < sorted.length; i++) {
    const f = sorted[i];
    const relPath = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const segs = relPath.split('/').filter(Boolean);
    const inferredGroup = segs.length >= 3 ? segs.slice(1, -1).join(' / ') : '';
    const baseName = f.name.replace(/\.(md|markdown|txt)$/i, '');
    const text = await f.text();
    const parsed = parseFrontmatterMarkdown(text, baseName, {
      author: defaults.author,
      group: inferredGroup,
      category: defaults.category,
      order: i + 1
    });
    out.push({
      title: parsed.title,
      author: parsed.author,
      group: parsed.group,
      source: parsed.source,
      summary: parsed.summary,
      tags: parsed.tags,
      order: parsed.order,
      content: parsed.content
    });
  }
  return out;
}

async function parseJsonFileToArticles(
  file: File,
  defaults: { author: string }
): Promise<StagedImportArticle[]> {
  const raw = JSON.parse(await file.text()) as unknown;
  const arr = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as { items?: unknown[] }).items)
      ? (raw as { items: unknown[] }).items
      : [];
  if (arr.length === 0) {
    throw new Error('JSON 中未找到文章数组（需为数组或含 items 数组的对象）');
  }
  return arr.map((entry, idx) => {
    const obj = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    return {
      title: String(obj.title || `第 ${idx + 1} 篇`).trim().slice(0, 200),
      author: String(obj.author || defaults.author || '').trim().slice(0, 160),
      group: String(obj.group || obj.chapter || '').trim().slice(0, 100),
      source: String(obj.source || '').trim().slice(0, 200),
      summary: String(obj.summary || '').trim().slice(0, 400),
      tags: parseTags(Array.isArray(obj.tags) ? obj.tags.map(String) : String(obj.tags || '')),
      order: clampOrder(obj.order, idx + 1),
      content: String(obj.content || obj.body || '').replace(/\r\n/g, '\n').slice(0, 150000)
    };
  });
}

export function CreatePackModal({ navigate }: CreatePackModalProps) {
  const {
    createPackModalOpen,
    setCreatePackModalOpen,
    createCollection,
    batchCreateDocs,
    recordRecentKey,
    pushToast
  } = useKnowledge();

  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('文集与专栏');
  const [defaultAuthor, setDefaultAuthor] = useState('');
  const [summary, setSummary] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [staged, setStaged] = useState<StagedImportArticle[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const folderRef = useRef<HTMLInputElement>(null);
  const mdFilesRef = useRef<HTMLInputElement>(null);
  const jsonFileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!createPackModalOpen) return;
    setTitle('');
    setCategory('文集与专栏');
    setDefaultAuthor('');
    setSummary('');
    setTagsInput('');
    setStaged([]);
    setErrorMsg('');
  }, [createPackModalOpen]);

  useEffect(() => {
    if (!createPackModalOpen) return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) setCreatePackModalOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [createPackModalOpen, submitting, setCreatePackModalOpen]);

  if (!createPackModalOpen) return null;

  const handleStageMd = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setErrorMsg('');
    try {
      const parsed = await parseMarkdownFilesToArticles(files, {
        author: defaultAuthor.trim(),
        category: category.trim() || '文集与专栏'
      });
      if (parsed.length === 0) {
        setErrorMsg('所选文件/文件夹中未找到 .md / .markdown / .txt 文件。');
        return;
      }
      setStaged((prev) => [...prev, ...parsed]);
      if (!title.trim()) {
        const firstRel = (files[0] as File & { webkitRelativePath?: string }).webkitRelativePath || '';
        const folderName = firstRel.split('/').filter(Boolean)[0];
        if (folderName) setTitle(folderName.slice(0, 120));
      }
    } catch (err) {
      setErrorMsg('读取文件失败：' + formatUiError(err));
    } finally {
      e.target.value = '';
    }
  };

  const handleStageJson = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    try {
      const parsed = await parseJsonFileToArticles(file, { author: defaultAuthor.trim() });
      setStaged((prev) => [...prev, ...parsed]);
      if (!title.trim()) {
        setTitle(file.name.replace(/\.json$/i, '').slice(0, 120));
      }
    } catch (err) {
      setErrorMsg('解析 JSON 失败：' + formatUiError(err));
    }
  };

  const handleCreate = async () => {
    if (submitting) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg('请填写知识库名称。');
      return;
    }
    setSubmitting(true);
    setErrorMsg('');
    try {
      const col = await createCollection({
        title: cleanTitle,
        category: category.trim() || '文集与专栏',
        defaultAuthor: defaultAuthor.trim(),
        summary: summary.trim(),
        tags: parseTags(tagsInput)
      });

      if (staged.length > 0) {
        const inputs: SaveDocInput[] = staged.map((a, idx) => ({
          collectionId: col.id,
          title: a.title,
          category: col.category,
          author: a.author || col.defaultAuthor,
          group: a.group,
          source: a.source,
          summary: a.summary,
          tags: a.tags,
          order: a.order || idx + 1,
          content: a.content
        }));
        await batchCreateDocs(inputs);
      }

      recordRecentKey(`pack:${col.id}`);
      setCreatePackModalOpen(false);
      pushToast(
        staged.length > 0
          ? `已创建《${col.title}》并导入 ${staged.length} 篇文章`
          : `已创建知识库《${col.title}》`,
        'ok'
      );
      navigate(`/kb/${col.id}`);
    } catch (err) {
      setErrorMsg(formatUiError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="新建云端知识库"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) setCreatePackModalOpen(false);
      }}
    >
      <div className="modal-card modal-card-wide">
        <div className="modal-head">
          <h2>新建云端知识库（文集）</h2>
          <button
            type="button"
            className="snw-close"
            disabled={submitting}
            onClick={() => setCreatePackModalOpen(false)}
          >
            ×
          </button>
        </div>
        <p className="modal-sub">
          适合收录多位作者的文章、读书笔记体系或课程讲义。创建后可直接在线新增、编辑，或批量导入整个 Markdown 文件夹，无需重新部署。
        </p>

        <div className="form-grid">
          <div className="field-row">
            <label htmlFor="new-pack-title">知识库名称 *</label>
            <input
              id="new-pack-title"
              type="text"
              className="text-input"
              maxLength={120}
              placeholder="例如：鲁迅杂文选 / 现代散文精读 / 读书笔记"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="field-row-2">
            <div className="field-row">
              <label htmlFor="new-pack-category">书架分类</label>
              <input
                id="new-pack-category"
                type="text"
                className="text-input"
                list="pack-category-options"
                maxLength={60}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              />
              <datalist id="pack-category-options">
                {DEFAULT_PACK_CATEGORIES.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
            <div className="field-row">
              <label htmlFor="new-pack-author">默认作者（可选）</label>
              <input
                id="new-pack-author"
                type="text"
                className="text-input"
                maxLength={120}
                placeholder="如：鲁迅、朱自清（留空支持每篇不同作者）"
                value={defaultAuthor}
                onChange={(e) => setDefaultAuthor(e.target.value)}
              />
            </div>
          </div>

          <div className="field-row">
            <label htmlFor="new-pack-summary">简介（可选）</label>
            <input
              id="new-pack-summary"
              type="text"
              className="text-input"
              maxLength={400}
              placeholder="简单说明收录范围或阅读目标…"
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
            />
          </div>

          <div className="field-row">
            <label htmlFor="new-pack-tags">标签（空格或逗号分隔）</label>
            <input
              id="new-pack-tags"
              type="text"
              className="text-input"
              placeholder="散文 随笔 精读"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
            />
          </div>
        </div>

        <div className="import-dropzone">
          <div className="import-dropzone-info">
            <strong>同时批量导入内容（可选）</strong>
            <span>支持 Markdown 文件夹（子目录自动转为章节分组）、多选 .md 或 JSON 数组</span>
          </div>
          <div className="import-dropzone-actions">
            <input
              ref={folderRef}
              type="file"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => void handleStageMd(e)}
              {...DIR_INPUT_ATTRS}
            />
            <input
              ref={mdFilesRef}
              type="file"
              multiple
              accept=".md,.markdown,.txt,text/markdown,text/plain"
              style={{ display: 'none' }}
              onChange={(e) => void handleStageMd(e)}
            />
            <input
              ref={jsonFileRef}
              type="file"
              accept=".json,application/json"
              style={{ display: 'none' }}
              onChange={(e) => void handleStageJson(e)}
            />
            <button type="button" className="hub-btn hub-btn-sm" onClick={() => folderRef.current?.click()}>
              选择文件夹
            </button>
            <button type="button" className="hub-btn hub-btn-sm" onClick={() => mdFilesRef.current?.click()}>
              多选 .md
            </button>
            <button type="button" className="hub-btn hub-btn-sm" onClick={() => jsonFileRef.current?.click()}>
              导入 JSON
            </button>
          </div>
          {staged.length > 0 && (
            <div className="staged-bar">
              <span>
                已准备导入 <strong>{staged.length}</strong> 篇文章
                {staged[0]?.group ? `（如分组「${staged[0].group}」）` : ''}
              </span>
              <button type="button" className="orig-link" onClick={() => setStaged([])}>
                清空
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="snw-alert" role="alert" style={{ marginTop: 12 }}>
            {errorMsg}
          </div>
        )}

        <div className="modal-actions">
          <button
            type="button"
            className="hub-btn hub-btn-sm"
            disabled={submitting}
            onClick={() => setCreatePackModalOpen(false)}
          >
            取消
          </button>
          <button
            type="button"
            className="hub-btn hub-btn-primary hub-btn-sm"
            disabled={submitting}
            onClick={() => void handleCreate()}
          >
            {submitting
              ? '创建中…'
              : staged.length > 0
                ? `创建并导入 ${staged.length} 篇`
                : '创建知识库'}
          </button>
        </div>
      </div>
    </div>
  );
}
