/**
 * QÉRA beyond Quintara: it may look things up on the web, but it always keeps them apart from what Quintara offers,
 * and it never books what it found there.
 */
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { BEYOND_QUINTARA, WITHIN_QUINTARA } from '@quintara/domain';
import type { QeraWebResult } from '@quintara/domain';
import { startServer } from './harness.ts';
import type { TestServer } from './harness.ts';
import { BraveWebSearch, CachedWebSearch, TavilyWebSearch, WikiWebSearch, webSearchFromEnv } from '../src/web-search.ts';
import type { WebSearch } from '../src/web-search.ts';

const MEMBER = { email: 'thandi@example.com' };

class FakeWeb implements WebSearch {
  readonly name = 'fake';
  queries: string[] = [];
  results: QeraWebResult[] = [
    { title: 'Kirstenbosch Summer Sunset Concerts', snippet: 'Open-air concerts in the botanical garden every Sunday.', url: 'https://www.sanbi.org/gardens/kirstenbosch/concerts', source: 'sanbi.org' },
    { title: 'The Blue Note Jazz Bar', snippet: 'Live jazz on Bree Street.', url: 'https://bluenote.example/', source: 'bluenote.example' },
  ];
  async search(query: string) { this.queries.push(query); return this.results; }
}

const web = new FakeWeb();
let server: TestServer;
before(async () => { server = await startServer({ webSearch: web, qeraLimit: 1000 }); });
after(async () => { await server.close(); });

describe('QÉRA within and beyond Quintara', () => {
  test('a recommendation shows Quintara first, then the web, each under its own heading', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    web.queries = [];
    const reply = (await api.sendQeraMessage('What would you recommend for me this weekend?')).messages.at(-1)!.text;
    const within = reply.indexOf(WITHIN_QUINTARA), beyond = reply.indexOf(BEYOND_QUINTARA);
    assert.ok(within >= 0, reply);
    assert.ok(beyond > within, reply);
    assert.match(reply.slice(beyond), /Kirstenbosch Summer Sunset Concerts.*\(sanbi\.org\) https:\/\/www\.sanbi\.org/);
    assert.match(reply.slice(beyond), /cannot book it/);
    assert.match(web.queries[0]!, /^things to do in Cape Town/);
  });

  test('a place the member names is what QÉRA looks for', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    web.queries = [];
    await api.sendQeraMessage('Any things to do in Stellenbosch this weekend?');
    assert.match(web.queries[0]!, /^things to do in Stellenbosch/);
  });

  test('asked to search the web, QÉRA does, and says it cannot book what it found', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    web.queries = [];
    const thread = await api.sendQeraMessage('Search the web for jazz bars in Cape Town');
    const reply = thread.messages.at(-1)!.text;
    assert.equal(web.queries[0], 'jazz bars in Cape Town');
    assert.ok(reply.includes(BEYOND_QUINTARA), reply);
    assert.match(reply, /The Blue Note Jazz Bar/);
    assert.equal(thread.pending, null);
  });

  test('nothing found on the web can be booked: QÉRA refers it to the Lifestyle Curator instead', async () => {
    const api = server.client();
    await api.signIn(MEMBER);
    const thread = await api.sendQeraMessage('Book me a table at The Blue Note Jazz Bar on Friday for two');
    assert.ok(thread.pending === null || /Lifestyle Curator|concierge/i.test(thread.pending.summary), JSON.stringify(thread.pending));
    assert.doesNotMatch(thread.messages.at(-1)!.text, /I can (reserve|book).*Blue Note/);
  });

  test('a guest may look beyond Quintara too', async () => {
    const api = server.client();
    await api.createGuestAccount({ fullName: 'Lerato Visitor', email: 'lerato.visitor@example.com' });
    const reply = (await api.sendQeraMessage('Search the web for wine farms near Franschhoek')).messages.at(-1)!.text;
    assert.ok(reply.includes(BEYOND_QUINTARA), reply);
  });
});

describe('web search providers', () => {
  const respond = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })) as unknown as typeof fetch;

  test('Brave results are trimmed, stripped of markup, and unsafe addresses are dropped', async () => {
    let asked: { url: string; headers: Record<string, string> } | null = null;
    const fetcher = (async (url: string, init: RequestInit) => { asked = { url, headers: init.headers as Record<string, string> }; return new Response(JSON.stringify({ web: { results: [
      { title: '<b>Table Mountain</b> cableway', description: 'Ride to the top &amp; back.', url: 'https://www.tablemountain.net/' },
      { title: 'Bad', description: 'x', url: 'javascript:alert(1)' },
    ] } })); }) as unknown as typeof fetch;
    const found = await new BraveWebSearch('key-1', fetcher).search('table mountain');
    assert.deepEqual(found, [{ title: 'Table Mountain cableway', snippet: 'Ride to the top & back.', url: 'https://www.tablemountain.net/', source: 'tablemountain.net' }]);
    assert.match(asked!.url, /q=table%20mountain/);
    assert.equal(asked!.headers['x-subscription-token'], 'key-1');
  });

  test('Tavily results are read the same way', async () => {
    const found = await new TavilyWebSearch('k', respond({ results: [{ title: 'Boulders Beach', content: 'Penguins.', url: 'https://boulders.example/' }] })).search('penguins');
    assert.equal(found[0]!.source, 'boulders.example');
  });

  test('without a key, Wikivoyage and Wikipedia answer, with links to their pages', async () => {
    const found = await new WikiWebSearch(respond({ query: { search: [{ title: 'Cape Winelands', snippet: 'The <span class="searchmatch">wine</span> region' }] } })).search('wine');
    assert.equal(found[0]!.url, 'https://en.wikivoyage.org/wiki/Cape_Winelands');
    assert.equal(found[0]!.snippet, 'The wine region');
  });

  test('a failing provider never reaches QÉRA, and answers are remembered', async () => {
    let calls = 0;
    const failing: WebSearch = { name: 'x', search: async () => { calls++; throw new Error('down'); } };
    assert.deepEqual(await new CachedWebSearch(failing).search('a'), []);
    const counting: WebSearch = { name: 'y', search: async () => { calls++; return []; } };
    const cached = new CachedWebSearch(counting);
    await cached.search('Jazz'); await cached.search('jazz ');
    assert.equal(calls, 2);
  });

  test('the provider follows the keys on the server', () => {
    assert.equal(webSearchFromEnv({ BRAVE_SEARCH_API_KEY: 'b' })!.name, 'brave');
    assert.equal(webSearchFromEnv({ TAVILY_API_KEY: 't' })!.name, 'tavily');
    assert.equal(webSearchFromEnv({})!.name, 'wiki');
    assert.equal(webSearchFromEnv({ QERA_WEB_SEARCH: 'off' }), null);
  });
});
