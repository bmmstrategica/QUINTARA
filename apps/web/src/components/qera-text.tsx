import { BEYOND_QUINTARA, WITHIN_QUINTARA } from '@quintara/domain';
import type { ReactNode } from 'react';

const URL_RE = /(https?:\/\/[^\s)]+)/g;
const host = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

/** Links in a QÉRA reply open in a new tab, showing only the site's name. Web pages are never trusted with our referrer. */
function linkify(text: string): ReactNode[] {
  return text.split(URL_RE).map((part, i) => (i % 2 === 1
    ? <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow" className="qweb-link">{host(part)} ↗</a>
    : part));
}

/**
 * A QÉRA reply, with what is within Quintara and what came from the web set apart, so a member can always tell
 * which is which: Quintara's own under a gold heading, the web's under a plain one with an outside-link mark.
 */
export function QeraText({ text }: { text: string }) {
  if (!text.includes(WITHIN_QUINTARA) && !text.includes(BEYOND_QUINTARA) && !URL_RE.test(text)) return <>{text}</>;
  URL_RE.lastIndex = 0;
  let section: 'within' | 'beyond' | null = null;
  return (
    <>
      {text.split('\n').map((line, i) => {
        if (line === WITHIN_QUINTARA || line === BEYOND_QUINTARA) {
          section = line === WITHIN_QUINTARA ? 'within' : 'beyond';
          const [title, note] = line.split(' · ');
          return <span key={i} className={`qsec ${section}`}><b>{title}</b><small>{note}</small></span>;
        }
        if (!line.trim()) { section = null; return <span key={i} className="qline gap" aria-hidden="true" />; }
        // A web result: title, then the site it came from, set off so it never reads as a Quintara partner.
        if (section === 'beyond' && line.startsWith('• ')) {
          const m = /^• (.*?) \(([^()]+)\) (https?:\/\/\S+)$/.exec(line);
          if (m) {
            const [, body, source, url] = m;
            const [title, ...rest] = body!.split(': ');
            return (
              <span key={i} className="qline qweb">
                <a href={url} target="_blank" rel="noopener noreferrer nofollow"><b>{title}</b></a>
                {rest.length ? <span className="qweb-snip">{rest.join(': ')}</span> : null}
                <small className="qweb-src">From the web · {source} ↗</small>
              </span>
            );
          }
        }
        return <span key={i} className={`qline${section ? ` in-${section}` : ''}`}>{linkify(line)}</span>;
      })}
    </>
  );
}
