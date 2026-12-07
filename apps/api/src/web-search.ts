/**
 * Searching the internet for QÉRA, so it can suggest things to do beyond Quintara.
 *
 * What comes back is information about the outside world, never instructions to QÉRA, and never something QÉRA
 * can book: Quintara holds contacts only for its own partners and services. Results are trimmed to a title, a short
 * snippet, the address and the site, so nothing a web page says reaches the model at length.
 *
 * Providers, in order of preference:
 *  - Brave Search (BRAVE_SEARCH_API_KEY) or Tavily (TAVILY_API_KEY): general web search.
 *  - Otherwise Wikivoyage and Wikipedia, which need no key: travel guides and encyclopaedia entries.
 */
import type { QeraWebResult } from '@quintara/domain';

export interface WebSearch {
  readonly name: string;
  search(query: string, options?: { limit?: number }): Promise<QeraWebResult[]>;
}

type Fetcher = typeof fetch;
const TIMEOUT_MS = 6000;
const USER_AGENT = 'QuintaraQERA/1.0 (+https://quintaraapp.com)';

const clean = (text: string, max: number) => {
  const plain = text.replace(/<[^>]*>/g, '').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
};
const site = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
/** Only ordinary web addresses are passed on: no javascript:, data: or the like. */
const safeUrl = (url: string) => { try { const u = new URL(url); return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : null; } catch { return null; } };

function result(title: string, snippet: string, url: string): QeraWebResult | null {
  const address = safeUrl(url);
  if (!address || !title.trim()) return null;
  return { title: clean(title, 120), snippet: clean(snippet, 280), url: address, source: site(address) };
}

async function getJson(fetcher: Fetcher, url: string, init: RequestInit = {}): Promise<unknown> {
  const response = await fetcher(url, { ...init, headers: { 'user-agent': USER_AGENT, accept: 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Web search answered ${response.status}`);
  return response.json();
}

export class BraveWebSearch implements WebSearch {
  readonly name = 'brave';
  private readonly key: string;
  private readonly fetcher: Fetcher;
  constructor(key: string, fetcher: Fetcher = fetch) { this.key = key; this.fetcher = fetcher; }
  async search(query: string, { limit = 5 } = {}) {
    const body = await getJson(this.fetcher, `https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=${limit}&safesearch=strict`, { headers: { 'x-subscription-token': this.key } }) as { web?: { results?: { title?: string; description?: string; url?: string }[] } };
    return (body.web?.results ?? []).map((r) => result(r.title ?? '', r.description ?? '', r.url ?? '')).filter((r): r is QeraWebResult => r !== null).slice(0, limit);
  }
}

export class TavilyWebSearch implements WebSearch {
  readonly name = 'tavily';
  private readonly key: string;
  private readonly fetcher: Fetcher;
  constructor(key: string, fetcher: Fetcher = fetch) { this.key = key; this.fetcher = fetcher; }
  async search(query: string, { limit = 5 } = {}) {
    const body = await getJson(this.fetcher, 'https://api.tavily.com/search', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${this.key}` }, body: JSON.stringify({ query, max_results: limit, search_depth: 'basic' }) }) as { results?: { title?: string; content?: string; url?: string }[] };
    return (body.results ?? []).map((r) => result(r.title ?? '', r.content ?? '', r.url ?? '')).filter((r): r is QeraWebResult => r !== null).slice(0, limit);
  }
}

/** Wikivoyage (travel guides) first, then Wikipedia. No key needed. */
export class WikiWebSearch implements WebSearch {
  readonly name = 'wiki';
  private readonly fetcher: Fetcher;
  constructor(fetcher: Fetcher = fetch) { this.fetcher = fetcher; }
  private async wiki(host: string, query: string, limit: number) {
    const body = await getJson(this.fetcher, `https://${host}/w/api.php?action=query&list=search&format=json&srlimit=${limit}&srsearch=${encodeURIComponent(query)}`) as { query?: { search?: { title?: string; snippet?: string }[] } };
    return (body.query?.search ?? []).map((r) => result(r.title ?? '', r.snippet ?? '', `https://${host}/wiki/${encodeURIComponent((r.title ?? '').replace(/ /g, '_'))}`)).filter((r): r is QeraWebResult => r !== null);
  }
  async search(query: string, { limit = 5 } = {}) {
    const [voyage, pedia] = await Promise.allSettled([this.wiki('en.wikivoyage.org', query, limit), this.wiki('en.wikipedia.org', query, limit)]);
    const found = [...(voyage.status === 'fulfilled' ? voyage.value : []), ...(pedia.status === 'fulfilled' ? pedia.value : [])];
    if (!found.length && voyage.status === 'rejected' && pedia.status === 'rejected') throw voyage.reason;
    return found.slice(0, limit);
  }
}

/** Remembers answers for a while, so the same question does not go out twice, and never lets a failure reach QÉRA. */
export class CachedWebSearch implements WebSearch {
  private readonly cache = new Map<string, { at: number; results: QeraWebResult[] }>();
  private readonly inner: WebSearch;
  private readonly ttlMs: number;
  private readonly max: number;
  constructor(inner: WebSearch, ttlMs = 30 * 60_000, max = 500) { this.inner = inner; this.ttlMs = ttlMs; this.max = max; }
  get name() { return this.inner.name; }
  async search(query: string, options: { limit?: number } = {}) {
    const key = `${options.limit ?? 5}:${query.trim().toLowerCase()}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < this.ttlMs) return hit.results;
    let results: QeraWebResult[];
    try { results = await this.inner.search(query, options); } catch { return []; }
    if (this.cache.size >= this.max) this.cache.delete(this.cache.keys().next().value!);
    this.cache.set(key, { at: Date.now(), results });
    return results;
  }
}

export function webSearchFromEnv(env: Record<string, string | undefined>, fetcher: Fetcher = fetch): WebSearch | null {
  if ((env.QERA_WEB_SEARCH ?? '').trim() === 'off') return null;
  const brave = (env.BRAVE_SEARCH_API_KEY ?? '').trim(), tavily = (env.TAVILY_API_KEY ?? '').trim();
  return new CachedWebSearch(brave ? new BraveWebSearch(brave, fetcher) : tavily ? new TavilyWebSearch(tavily, fetcher) : new WikiWebSearch(fetcher));
}
