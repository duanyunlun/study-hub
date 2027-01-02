export interface TocItem {
  level: number;
  id: string;
  text: string;
}

export interface RenderedMarkdown {
  html: string;
  toc: TocItem[];
}

export interface MarkdownRenderOptions {
  resolveWikiLink?: (target: string) => { href: string; title: string } | null;
}

function esc(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHref(raw: string): string {
  const u = String(raw || '').trim();
  if (/^(https?:\/\/|\.\/|\.\.\/|\/[^/]|#)/i.test(u)) return esc(u);
  return '#';
}

function renderInline(text: string, options?: MarkdownRenderOptions): string {
  const tokens: string[] = [];
  const stash = (html: string) => {
    tokens.push(html);
    return `\u0000TOK${tokens.length - 1}\u0000`;
  };

  let s = String(text).replace(/`([^`]+)`/g, (_, code: string) =>
    stash(`<code>${esc(code)}</code>`)
  );

  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, url: string) => {
    const cleanUrl = url.trim();
    const isExt = /^https?:\/\//i.test(cleanUrl);
    const target = isExt ? ' target="_blank" rel="noopener noreferrer"' : '';
    const spaAttr = !isExt && cleanUrl.startsWith('/') ? ` data-spa-href="${esc(cleanUrl)}"` : '';
    return stash(`<a href="${safeHref(cleanUrl)}"${spaAttr}${target}>${esc(label)}</a>`);
  });

  s = s.replace(/\[\[([^\]\n]+)\]\]/g, (_, inner: string) => {
    const trimmed = inner.trim();
    if (!trimmed) return esc(`[[${inner}]]`);
    const pipeIdx = trimmed.indexOf('|');
    const target = (pipeIdx >= 0 ? trimmed.slice(0, pipeIdx) : trimmed).trim();
    const displayLabel = (pipeIdx >= 0 ? trimmed.slice(pipeIdx + 1) : target).trim() || target;
    const resolved = options?.resolveWikiLink ? options.resolveWikiLink(target) : null;
    if (resolved && resolved.href.startsWith('/')) {
      return stash(
        `<a href="${esc(resolved.href)}" class="wiki-link" data-spa-href="${esc(resolved.href)}" title="${esc(resolved.title)}">${esc(displayLabel)}</a>`
      );
    }
    return stash(
      `<span class="wiki-link wiki-link-missing" role="button" tabindex="0" data-wiki-missing="${esc(target)}" title="尚未找到对应条目，点击搜索">${esc(displayLabel)}</span>`
    );
  });

  s = esc(s);
  s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
  s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  s = s.replace(/\u0000TOK(\d+)\u0000/g, (_, i: string) => tokens[Number(i)] || '');
  return s;
}

export function parseMarkdown(md: string, options?: MarkdownRenderOptions): RenderedMarkdown {
  const lines = String(md || '').replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  const toc: TocItem[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fence = line.match(/^```([A-Za-z0-9_+-]*)\s*$/);
    if (fence) {
      const lang = esc(fence[1] || '');
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) {
        buf.push(esc(lines[i]));
        i++;
      }
      i++;
      out.push(`<pre><code class="lang-${lang}">${buf.join('\n')}</code></pre>`);
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    // Horizontal rule
    if (/^(?:---+|\*\*\*+|___+)\s*$/.test(line.trim())) {
      out.push('<hr />');
      i++;
      continue;
    }

    // Headings (h1-h4)
    const hm = line.match(/^(#{1,4})\s+(.+?)\s*$/);
    if (hm) {
      const level = hm[1].length;
      const text = hm[2];
      const id = `h-${toc.length}`;
      if (level <= 3) {
        toc.push({ level, id, text });
      }
      out.push(`<h${level} id="${id}">${renderInline(text, options)}</h${level}>`);
      i++;
      continue;
    }

    // GFM table
    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(lines[i + 1])
    ) {
      const splitRow = (r: string) =>
        r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      out.push(
        '<div class="md-table-wrap"><table><thead><tr>' +
          headers.map((h) => `<th>${renderInline(h, options)}</th>`).join('') +
          '</tr></thead><tbody>' +
          rows.map((r) => `<tr>${r.map((c) => `<td>${renderInline(c, options)}</td>`).join('')}</tr>`).join('') +
          '</tbody></table></div>'
      );
      continue;
    }

    // Blockquote
    if (line.startsWith('>')) {
      const bq: string[] = [];
      while (i < lines.length && lines[i].startsWith('>')) {
        bq.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      out.push(`<blockquote>${bq.map((l) => `<p>${renderInline(l, options)}</p>`).join('')}</blockquote>`);
      continue;
    }

    // Unordered list
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*[-*+]\s+/, ''), options)}</li>`);
        i++;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    // Ordered list
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
        items.push(`<li>${renderInline(lines[i].replace(/^\s*\d+\.\s+/, ''), options)}</li>`);
        i++;
      }
      out.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    // Paragraph
    const pbuf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^(```|#{1,3}\s|>|\s*[-*+]\s+|\s*\d+\.\s+|(?:---+|\*\*\*+|___+)\s*$)/.test(lines[i])
    ) {
      pbuf.push(renderInline(lines[i].trim(), options));
      i++;
    }
    out.push(`<p>${pbuf.join('<br />')}</p>`);
  }

  return { html: out.join('\n'), toc };
}
