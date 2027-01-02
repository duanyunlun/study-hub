import { Fragment, type ReactNode } from 'react';
import type { CorpusItem } from '../lib/types';

interface ArticleBodyProps {
  item: CorpusItem;
  text: string;
  centerPoetryCats: string[];
}

function shouldCenterPoetry(item: CorpusItem, text: string, centerCats: string[]): boolean {
  if (!centerCats.includes(item.catType)) return false;
  if (!text || text.length > 260) return false;
  if (
    item.title.includes('（并序）') ||
    item.title.includes('戏') ||
    item.title.includes('窦娥冤') ||
    item.title.includes('游园')
  ) {
    return false;
  }
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  return lines.reduce((m, s) => Math.max(m, s.length), 0) <= 34;
}

function isFreeVerseText(item: CorpusItem, text: string): boolean {
  // Only apply to non-history, non-proletarian literary lines that look like modern verse
  if (
    item.catType === '综述要点' ||
    item.catType === '详细讲述' ||
    item.catType === '文献与大事记' ||
    item.catType === '哲学与方法论' ||
    item.catType === '政治经济学' ||
    item.catType === '科学社会主义与党建' ||
    item.catType === '革命战略与实践'
  ) {
    return false;
  }
  const lines = text.split('\n').map((s) => s.trim()).filter(Boolean);
  if (lines.length < 6) return false;
  const maxLen = lines.reduce((m, s) => Math.max(m, s.length), 0);
  const avgLen = lines.reduce((sum, s) => sum + s.length, 0) / lines.length;
  const hasProseMarker = lines.some((l) =>
    /^(?:【|第[一二三四五六七八九十]+[回章节]|（\d{4}|\d+月\d+日)/.test(l)
  );
  if (hasProseMarker) return false;
  return maxLen <= 38 && avgLen <= 19;
}

function renderInlineNotes(text: string, keyPrefix: string): ReactNode {
  // Softly style Marx/Engels/Lenin/Mao editorial inline notes like ［注：...］ or [注：...]
  const parts = text.split(/([［\[]注[:：][^］\]]+[］\]])/g);
  if (parts.length === 1) return text;
  return parts.map((part, idx) => {
    if (/^[［\[]注[:：]/.test(part)) {
      return (
        <span key={`${keyPrefix}-n-${idx}`} className="article-inline-note">
          {part}
        </span>
      );
    }
    return <Fragment key={`${keyPrefix}-t-${idx}`}>{part}</Fragment>;
  });
}

function shortDomainLabel(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.replace(/^www\./, '');
    if (host === '12371.cn') return '共产党员网原文 ↗';
    if (host === 'dswxyjy.org.cn') return '党史和文献研究院 ↗';
    if (host === 'cpc.people.com.cn') return '中国共产党新闻网 ↗';
    if (host === 'gov.cn') return '中国政府网 ↗';
    if (host.endsWith('.gov.cn')) return `${host} ↗`;
    return `${host} ↗`;
  } catch {
    return '查看来源 ↗';
  }
}

export function LinkifiedText({ text }: { text: string }) {
  const urlRe = /(https?:\/\/[^\s，。；、）)》」"']+)/g;
  const parts = String(text || '').split(urlRe);
  return (
    <>
      {parts.map((part, i) => {
        if (/^https?:\/\//i.test(part)) {
          return (
            <a
              key={i}
              href={part}
              target="_blank"
              rel="noopener noreferrer"
              className="note-ext-link"
              title={part}
            >
              {shortDomainLabel(part)}
            </a>
          );
        }
        return <Fragment key={i}>{part}</Fragment>;
      })}
    </>
  );
}

export function FormattedNoteText({
  text,
  className = ''
}: {
  text: string;
  className?: string;
}) {
  const lines = String(text || '')
    .split(/\n+/)
    .map((ln) => ln.trim())
    .filter(Boolean);

  if (lines.length === 0) return null;

  return (
    <div className={`note-formatted-text ${className}`.trim()}>
      {lines.map((ln, idx) => {
        const kv = ln.match(/^([\u4e00-\u9fffA-Za-z]{2,8})[：:]\s*(.+)$/);
        if (kv) {
          return (
            <div key={idx} className="note-kv-line">
              <span className="note-kv-label">{kv[1]}</span>
              <span className="note-kv-val">
                <LinkifiedText text={kv[2]} />
              </span>
            </div>
          );
        }
        return (
          <p key={idx} className="note-para">
            <LinkifiedText text={ln} />
          </p>
        );
      })}
    </div>
  );
}

export function ArticleBody({ item, text, centerPoetryCats }: ArticleBodyProps) {
  const isCenteredPoetry = shouldCenterPoetry(item, text, centerPoetryCats);
  const isLongPoetry = !isCenteredPoetry && centerPoetryCats.includes(item.catType);

  if (isCenteredPoetry || isLongPoetry) {
    const stanzas = text
      .split(/\n{2,}/)
      .map((st) => st.split('\n').map((l) => l.trim()).filter(Boolean))
      .filter((st) => st.length > 0);

    return (
      <div className={`article-body ${isCenteredPoetry ? 'is-poetry' : 'is-poetry-long'}`}>
        {stanzas.map((st, si) => (
          <div key={si} className="article-stanza">
            {st.map((ln, li) => (
              <div key={li} className="article-verse-line">
                {ln}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  if (isFreeVerseText(item, text)) {
    const stanzas = text
      .split(/\n{2,}/)
      .map((st) => st.split('\n').map((l) => l.trim()).filter(Boolean))
      .filter((st) => st.length > 0);

    return (
      <div className="article-body is-verse">
        {stanzas.map((st, si) => (
          <div key={si} className="article-stanza">
            {st.map((ln, li) => (
              <div key={li} className="article-verse-line">
                {ln}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }

  // Structured prose / history / classics rendering
  const rawLines = text.split('\n');
  const nodes: ReactNode[] = [];
  let inQuoteSection = false;
  let nonEmptySeen = 0;

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].trim();
    if (!line) continue;
    const lineIdx = nonEmptySeen;
    nonEmptySeen += 1;

    // 1. Standalone year badge inside chronicles, e.g. 【1921年】
    if (/^【\d{4}年】$/.test(line)) {
      inQuoteSection = false;
      nodes.push(
        <h3 key={`yr-${i}`} className="article-year-head">
          {line.slice(1, -1)}
        </h3>
      );
      continue;
    }

    // 2. Standalone bracket heading, e.g. 【时间跨度与时代定位】 / 【相关史料引述】
    if (/^【[^】]{1,28}】$/.test(line)) {
      const label = line.slice(1, -1).trim();
      inQuoteSection = label.includes('引述') || label.includes('摘录');
      nodes.push(
        <h3 key={`bh-${i}`} className="article-subhead">
          {label}
        </h3>
      );
      continue;
    }

    // 3. Inline bracket heading + content, e.g. 【历史意义】...
    const inlineBracket = line.match(/^【([^】]{2,16})】\s*(.+)$/);
    if (inlineBracket) {
      const label = inlineBracket[1].trim();
      inQuoteSection = label.includes('引述') || label.includes('摘录');
      nodes.push(
        <h3 key={`ibh-${i}`} className="article-subhead">
          {label}
        </h3>
      );
      nodes.push(
        <p key={`ibp-${i}`} className="article-p">
          {renderInlineNotes(inlineBracket[2].trim(), `ib-${i}`)}
        </p>
      );
      continue;
    }

    // 4. Date subtitle right at the start of classic works, e.g. （一九二八年十月五日）
    if (
      lineIdx <= 1 &&
      /^[（(][一二三四五六七八九十〇零\d]{2,4}年[^）)]{0,28}[）)]$/.test(line)
    ) {
      nodes.push(
        <div key={`dt-${i}`} className="article-date-sub">
          {line}
        </div>
      );
      continue;
    }

    // 5. Classical novel chapter heading or short section heading
    if (
      /^第[一二三四五六七八九十百千\d]+[回章节幕篇]\s+.+/.test(line) &&
      line.length <= 44
    ) {
      nodes.push(
        <h3 key={`ch-${i}`} className="article-chapter-head">
          {line}
        </h3>
      );
      continue;
    }

    if (
      line.length <= 34 &&
      !/[。！？；，,]$/.test(line) &&
      (/^(?:导言|引言|结语|序言|前言|跋|后记|结束语|编者按)/.test(line) ||
        /^(?:[一二三四五六七八九十]+)\s*[、　.]\s*\S+/.test(line) ||
        /^[（(][一二三四五六七八九十]+[）)]\s*\S+/.test(line) ||
        /^第[一二三四五六七八九十]+个问题[:：]/.test(line) ||
        /^第[一二三四五六七八九十]+[章节部分]\s*\S*/.test(line))
    ) {
      inQuoteSection = false;
      nodes.push(
        <h3 key={`sh-${i}`} className="article-section-h">
          {line}
        </h3>
      );
      continue;
    }

    // 6. Chronicle entry, e.g. 7月23日 中国共产党第一次全国代表大会…
    const chron = line.match(
      /^(\d{1,2}月(?:\d{1,2}日)?(?:[－—~]\d{1,2}月?\d{1,2}日|[－—~]\d{1,2}日)?(?:\s*中旬|\s*上旬|\s*下旬)?|同日|翌年[^\s]{0,6}|\d{1,2}月上旬|\d{1,2}月中旬|\d{1,2}月下旬)\s+(.+)$/
    );
    if (chron && item.catType === '文献与大事记') {
      nodes.push(
        <div key={`cr-${i}`} className="article-chronicle-row">
          <span className="article-chronicle-date">{chron[1]}</span>
          <span className="article-chronicle-text">
            {renderInlineNotes(chron[2], `cr-${i}`)}
          </span>
        </div>
      );
      continue;
    }

    // 7. Bullet or numbered list item
    const bullet = line.match(/^([·•]|—)\s+(.+)$/);
    if (bullet) {
      nodes.push(
        <div key={`bl-${i}`} className="article-list-item">
          <span className="article-list-marker" aria-hidden="true">·</span>
          <span className="article-list-text">
            {renderInlineNotes(bullet[2], `bl-${i}`)}
          </span>
        </div>
      );
      continue;
    }

    const numItem = line.match(/^(\d{1,2})[\.、]\s+(.+)$/);
    if (numItem) {
      nodes.push(
        <div key={`nl-${i}`} className="article-list-item is-numbered">
          <span className="article-list-marker">{numItem[1]}.</span>
          <span className="article-list-text">
            {renderInlineNotes(numItem[2], `nl-${i}`)}
          </span>
        </div>
      );
      continue;
    }

    // 8. Dialogue/quote line under 【相关史料引述】
    if (inQuoteSection && /^“/.test(line)) {
      nodes.push(
        <blockquote key={`qt-${i}`} className="article-quote-block">
          {renderInlineNotes(line, `qt-${i}`)}
        </blockquote>
      );
      continue;
    }

    // 9. Standard Q&A or short answer prefix like 答：...
    if (/^答[:：]/.test(line)) {
      nodes.push(
        <p key={`qa-${i}`} className="article-p article-qa-answer">
          {renderInlineNotes(line, `qa-${i}`)}
        </p>
      );
      continue;
    }

    // 10. Normal prose paragraph
    nodes.push(
      <p key={`p-${i}`} className="article-p">
        {renderInlineNotes(line, `p-${i}`)}
      </p>
    );
  }

  return <div className="article-body is-prose">{nodes}</div>;
}
