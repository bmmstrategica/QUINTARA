/**
 * Gmail and Google Calendar for QÉRA Communications and QÉRA Agenda.
 *
 * - The user connects with Google's own consent screen, choosing Gmail, Calendar or both; each consent is recorded.
 *   Tokens are encrypted at rest; disconnecting revokes them at Google and deletes what QÉRA kept.
 * - Gmail: QÉRA reads who wrote, the subject and Google's short snippet (never the body), and keeps only that and the
 *   signals it reads (urgent, needs a reply, commitments, a follow-up date). It drafts replies; a draft reaches Gmail
 *   only when the user approves it, as a draft they send themselves. QÉRA never sends email.
 * - Calendar: the next week's events, conflicts and meeting preparation. A meeting QÉRA proposes is created only
 *   when the user approves it.
 * - Syncing happens when the user opens QÉRA (at most every few minutes), not in the background, to keep API use low.
 */
import { randomBytes } from 'node:crypto';
import { emailSignals, findConflicts } from '@quintara/domain';
import { z } from 'zod';
import { openAddress as open_, sealAddress as seal_ } from './calendar.ts';
import { audit } from './context.ts';
import type { RequestContext } from './context.ts';
import type { Db, Queryable } from './db.ts';
import { conflict, HttpError, notFound, validation } from './errors.ts';
import { loadSettings } from './qera-gateway/model.ts';
import { costMicro } from './qera-gateway/pricing.ts';
import type { LlmProvider, ProviderName } from './qera-gateway/providers.ts';
import { person } from './platform.ts';

export type GoogleFetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ status: number; json(): Promise<any> }>; // eslint-disable-line @typescript-eslint/no-explicit-any
export interface GoogleConfig { clientId: string; clientSecret: string; redirectUri: string; webUrl: string; secret: string; fetch?: GoogleFetch }

const AUTH = 'https://accounts.google.com/o/oauth2/v2/auth', TOKEN = 'https://oauth2.googleapis.com/token', REVOKE = 'https://oauth2.googleapis.com/revoke';
const USERINFO = 'https://openidconnect.googleapis.com/v1/userinfo';
const GMAIL = 'https://gmail.googleapis.com/gmail/v1/users/me', CAL = 'https://www.googleapis.com/calendar/v3/calendars/primary';
const SCOPE = { base: ['openid', 'email'], gmail: ['https://www.googleapis.com/auth/gmail.readonly', 'https://www.googleapis.com/auth/gmail.compose'], calendar: ['https://www.googleapis.com/auth/calendar.events'] };
const SYNC_EVERY_MS = 5 * 60_000;

const f = (cfg: GoogleConfig): GoogleFetch => cfg.fetch ?? (async (url, init) => { const r = await fetch(url, init); return { status: r.status, json: () => r.json() }; });
const form = (o: Record<string, string>) => new URLSearchParams(o).toString();
const notConfigured = () => new HttpError(503, 'Connecting Google is not switched on yet. It will be available soon.');

/* ---------- Connection ---------- */

export async function status(db: Queryable, ctx: RequestContext, cfg: GoogleConfig | null) {
  const { userId } = person(ctx);
  const r = (await db.query<{ email: string; gmail: boolean; calendar: boolean; connected_at: string; gmail_synced_at: string | null; calendar_synced_at: string | null; sync_error: string | null }>(
    'SELECT email, gmail, calendar, connected_at::text, gmail_synced_at::text, calendar_synced_at::text, sync_error FROM qera_google_accounts WHERE user_id = $1', [userId]))[0];
  return { configured: Boolean(cfg), connected: Boolean(r), email: r?.email ?? null, gmail: r?.gmail ?? false, calendar: r?.calendar ?? false,
    gmailSyncedAt: r?.gmail_synced_at ?? null, calendarSyncedAt: r?.calendar_synced_at ?? null, error: r?.sync_error ?? null };
}

/** Starts the connection: records consent, then returns Google's consent screen address. */
export async function connect(db: Queryable, ctx: RequestContext, cfg: GoogleConfig | null, body: unknown) {
  const { userId } = person(ctx);
  const b = z.object({ gmail: z.boolean(), calendar: z.boolean(), consent: z.literal(true) }).safeParse(body ?? {});
  if (!b.success) throw validation([{ path: ['consent'], message: 'Choose Gmail, Calendar or both, and agree to what QÉRA will read.' }]);
  if (!b.data.gmail && !b.data.calendar) throw validation([{ path: ['gmail'], message: 'Choose Gmail, Calendar or both.' }]);
  if (!cfg) throw notConfigured();
  if (b.data.gmail) await db.query(`INSERT INTO consent_events (user_id, consent_key, granted) VALUES ($1, 'qera_gmail', true)`, [userId]);
  if (b.data.calendar) await db.query(`INSERT INTO consent_events (user_id, consent_key, granted) VALUES ($1, 'qera_calendar', true)`, [userId]);
  const state = seal_(JSON.stringify({ u: userId, g: b.data.gmail, c: b.data.calendar, e: Date.now() + 10 * 60_000, n: randomBytes(8).toString('hex') }), cfg.secret);
  const scope = [...SCOPE.base, ...(b.data.gmail ? SCOPE.gmail : []), ...(b.data.calendar ? SCOPE.calendar : [])].join(' ');
  return { url: `${AUTH}?${form({ client_id: cfg.clientId, redirect_uri: cfg.redirectUri, response_type: 'code', scope, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state })}` };
}

/** Google sends the user back here. Returns where to send them in the app. */
export async function callback(db: Db, ctx: RequestContext, cfg: GoogleConfig | null, q: { code?: string; state?: string; error?: string }): Promise<string> {
  if (!cfg) throw notConfigured();
  const back = (result: string) => `${cfg.webUrl}/qera/profile?google=${result}`;
  if (q.error || !q.code || !q.state) return back('cancelled');
  let st: { u: string; g: boolean; c: boolean; e: number };
  try { st = JSON.parse(open_(q.state, cfg.secret)); } catch { return back('failed'); }
  if (st.e < Date.now() || (ctx.userId && ctx.userId !== st.u)) return back('failed');
  const http = f(cfg);
  const tok = await http(TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ code: q.code, client_id: cfg.clientId, client_secret: cfg.clientSecret, redirect_uri: cfg.redirectUri, grant_type: 'authorization_code' }) });
  const t = await tok.json();
  if (tok.status !== 200 || !t.refresh_token || !t.access_token) return back('failed');
  const granted = String(t.scope ?? '').split(' ');
  const me = await (await http(USERINFO, { headers: { authorization: `Bearer ${t.access_token}` } })).json();
  const gmail = st.g && SCOPE.gmail.every((s) => granted.includes(s)), calendar = st.c && SCOPE.calendar.every((s) => granted.includes(s));
  await db.query(`INSERT INTO qera_google_accounts (user_id, email, scopes, gmail, calendar, refresh_sealed, access_sealed, access_expires) VALUES ($1, $2, $3, $4, $5, $6, $7, now() + ($8 || ' seconds')::interval)
    ON CONFLICT (user_id) DO UPDATE SET email = EXCLUDED.email, scopes = EXCLUDED.scopes, gmail = EXCLUDED.gmail, calendar = EXCLUDED.calendar, refresh_sealed = EXCLUDED.refresh_sealed,
      access_sealed = EXCLUDED.access_sealed, access_expires = EXCLUDED.access_expires, connected_at = now(), sync_error = NULL`,
  [st.u, String(me.email ?? ''), granted, gmail, calendar, seal_(t.refresh_token, cfg.secret), seal_(t.access_token, cfg.secret), String(Number(t.expires_in ?? 3600) - 60)]);
  await audit(db, st.u, 'qera.google.connected', 'user', st.u, { gmail, calendar });
  return back('connected');
}

export async function disconnect(db: Db, ctx: RequestContext, cfg: GoogleConfig | null) {
  const { userId } = person(ctx);
  const r = (await db.query<{ refresh_sealed: string; gmail: boolean; calendar: boolean }>('SELECT refresh_sealed, gmail, calendar FROM qera_google_accounts WHERE user_id = $1', [userId]))[0];
  if (!r) return;
  if (cfg) { try { await f(cfg)(REVOKE, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ token: open_(r.refresh_sealed, cfg.secret) }) }); } catch { /* removed here regardless */ } }
  await db.tx(async (tx) => {
    await tx.query('DELETE FROM qera_google_accounts WHERE user_id = $1', [userId]);
    await tx.query('DELETE FROM qera_email_items WHERE user_id = $1', [userId]);
    await tx.query(`DELETE FROM qera_email_drafts WHERE user_id = $1 AND status = 'draft'`, [userId]);
    await tx.query(`DELETE FROM calendar_events WHERE user_id = $1 AND uid LIKE 'google:%'`, [userId]);
    if (r.gmail) await tx.query(`INSERT INTO consent_events (user_id, consent_key, granted) VALUES ($1, 'qera_gmail', false)`, [userId]);
    if (r.calendar) await tx.query(`INSERT INTO consent_events (user_id, consent_key, granted) VALUES ($1, 'qera_calendar', false)`, [userId]);
  });
  await audit(db, userId, 'qera.google.disconnected', 'user', userId, null);
}

/** A current access token, refreshed when it has expired. */
async function token(db: Queryable, cfg: GoogleConfig, userId: string): Promise<{ token: string; gmail: boolean; calendar: boolean } | null> {
  const r = (await db.query<{ refresh_sealed: string; access_sealed: string | null; fresh: boolean; gmail: boolean; calendar: boolean }>(
    'SELECT refresh_sealed, access_sealed, access_expires > now() AS fresh, gmail, calendar FROM qera_google_accounts WHERE user_id = $1', [userId]))[0];
  if (!r) return null;
  if (r.fresh && r.access_sealed) return { token: open_(r.access_sealed, cfg.secret), gmail: r.gmail, calendar: r.calendar };
  const res = await f(cfg)(TOKEN, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: form({ refresh_token: open_(r.refresh_sealed, cfg.secret), client_id: cfg.clientId, client_secret: cfg.clientSecret, grant_type: 'refresh_token' }) });
  const t = await res.json();
  if (res.status !== 200 || !t.access_token) {
    await db.query('UPDATE qera_google_accounts SET sync_error = $2 WHERE user_id = $1', [userId, 'Google asked to reconnect. Open Profile and connect Google again.']);
    return null;
  }
  await db.query(`UPDATE qera_google_accounts SET access_sealed = $2, access_expires = now() + ($3 || ' seconds')::interval, sync_error = NULL WHERE user_id = $1`, [userId, seal_(t.access_token, cfg.secret), String(Number(t.expires_in ?? 3600) - 60)]);
  return { token: t.access_token, gmail: r.gmail, calendar: r.calendar };
}

/* ---------- Sync ---------- */

const header = (m: { payload?: { headers?: { name: string; value: string }[] } }, name: string) => m.payload?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
const parseFrom = (v: string) => { const m = /^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/.exec(v); return m ? { name: m[1]!.trim(), email: m[2]!.trim() } : { name: '', email: v.trim() }; };

/** Refreshes Gmail and Calendar for the user, if they are connected and it has been a few minutes. */
export async function syncIfDue(db: Db, cfg: GoogleConfig | null, userId: string, today: string, emailDays: number, force = false): Promise<void> {
  if (!cfg) return;
  const due = (await db.query<{ g: boolean; c: boolean }>(`SELECT gmail AND (gmail_synced_at IS NULL OR gmail_synced_at < now() - ($2 || ' milliseconds')::interval OR $3) AS g,
      calendar AND (calendar_synced_at IS NULL OR calendar_synced_at < now() - ($2 || ' milliseconds')::interval OR $3) AS c FROM qera_google_accounts WHERE user_id = $1`, [userId, String(SYNC_EVERY_MS), force]))[0];
  if (!due || (!due.g && !due.c)) return;
  const t = await token(db, cfg, userId);
  if (!t) return;
  const http = f(cfg), auth = { authorization: `Bearer ${t.token}` };
  try {
    if (due.g) {
      const list = await (await http(`${GMAIL}/messages?${form({ q: `newer_than:${emailDays}d -in:sent -category:promotions -category:social -category:forums`, maxResults: '30' })}`, { headers: auth })).json();
      for (const { id } of (list.messages ?? []) as { id: string }[]) {
        if ((await db.query('SELECT 1 FROM qera_email_items WHERE user_id = $1 AND message_id = $2', [userId, id])).length) continue;
        const m = await (await http(`${GMAIL}/messages/${encodeURIComponent(id)}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`, { headers: auth })).json();
        const from = parseFrom(header(m, 'From')), subject = header(m, 'Subject').slice(0, 300), snippet = String(m.snippet ?? '').slice(0, 500);
        const receivedAt = new Date(Number(m.internalDate) || Date.parse(header(m, 'Date')) || Date.now()).toISOString();
        const sig = emailSignals({ from: `${from.name} ${from.email}`, subject, snippet, receivedAt }, today);
        const labels: string[] = m.labelIds ?? [];
        await db.query(`INSERT INTO qera_email_items (user_id, message_id, thread_id, from_name, from_email, subject, snippet, received_at, unread, important, urgent, needs_reply, commitments, follow_up_on)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) ON CONFLICT DO NOTHING`,
        [userId, id, String(m.threadId ?? ''), from.name.slice(0, 120), from.email.slice(0, 200), subject, snippet, receivedAt, labels.includes('UNREAD'), labels.includes('IMPORTANT'), sig.urgent || (labels.includes('IMPORTANT') && sig.needsReply), sig.needsReply, sig.commitments, sig.followUpOn]);
      }
      await db.query(`DELETE FROM qera_email_items WHERE user_id = $1 AND received_at < now() - interval '30 days'`, [userId]);
      await db.query('UPDATE qera_google_accounts SET gmail_synced_at = now() WHERE user_id = $1', [userId]);
    }
    if (due.c) {
      const from = new Date(`${today}T00:00:00Z`), to = new Date(from.getTime() + 8 * 86_400_000);
      const ev = await (await http(`${CAL}/events?${form({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: 'true', orderBy: 'startTime', maxResults: '100' })}`, { headers: auth })).json();
      await db.tx(async (tx) => {
        await tx.query(`DELETE FROM calendar_events WHERE user_id = $1 AND uid LIKE 'google:%'`, [userId]);
        for (const e of (ev.items ?? []) as { id: string; status?: string; summary?: string; location?: string; start?: { dateTime?: string; date?: string }; end?: { dateTime?: string; date?: string }; attendees?: { email: string; self?: boolean }[] }[]) {
          if (e.status === 'cancelled' || !e.start) continue;
          const allDay = !e.start.dateTime, starts = e.start.dateTime ?? `${e.start.date}T00:00:00Z`, ends = e.end?.dateTime ?? (e.end?.date ? `${e.end.date}T00:00:00Z` : null);
          await tx.query(`INSERT INTO calendar_events (user_id, uid, starts_at, ends_at, all_day, title, location, attendees) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING`,
            [userId, `google:${e.id}`.slice(0, 300), starts, ends, allDay, (e.summary ?? '').slice(0, 200), (e.location ?? '').slice(0, 200), (e.attendees ?? []).filter((a) => !a.self).map((a) => a.email).slice(0, 30)]);
        }
      });
      await db.query('UPDATE qera_google_accounts SET calendar_synced_at = now() WHERE user_id = $1', [userId]);
    }
    await db.query('UPDATE qera_google_accounts SET sync_error = NULL WHERE user_id = $1', [userId]);
  } catch {
    await db.query('UPDATE qera_google_accounts SET sync_error = $2 WHERE user_id = $1', [userId, 'Google could not be reached just now. QÉRA will try again shortly.']);
  }
}

/* ---------- Communications ---------- */

const ITEM = `SELECT message_id AS id, thread_id AS "threadId", from_name AS "fromName", from_email AS "fromEmail", subject, snippet, received_at AS "receivedAt", unread, important, urgent,
  needs_reply AS "needsReply", commitments, to_char(follow_up_on, 'YYYY-MM-DD') AS "followUpOn", state, life_item_id AS "lifeItemId" FROM qera_email_items`;

export async function communications(db: Db, ctx: RequestContext, cfg: GoogleConfig | null, today: string, emailDays: number) {
  const { userId } = person(ctx);
  await syncIfDue(db, cfg, userId, today, emailDays);
  const items = await db.query(`${ITEM} WHERE user_id = $1 AND state <> 'done' AND received_at > now() - ($2 || ' days')::interval ORDER BY urgent DESC, needs_reply DESC, received_at DESC LIMIT 60`, [userId, String(emailDays)]);
  const drafts = await db.query(`SELECT id, message_id AS "messageId", to_email AS "to", subject, body, status, created_at AS "createdAt" FROM qera_email_drafts WHERE user_id = $1 AND status <> 'discarded' ORDER BY created_at DESC LIMIT 20`, [userId]);
  const conn = await status(db, ctx, cfg);
  const urgent = items.filter((i) => i.urgent).length, reply = items.filter((i) => i.needsReply).length, commitments = items.reduce((s, i) => s + (i.commitments as string[]).length, 0);
  return { connection: conn, items, drafts, summary: { urgent, needsReply: reply, commitments, followUps: items.filter((i) => i.followUpOn && String(i.followUpOn) <= today).length } };
}

export async function setEmailState(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = person(ctx);
  const b = z.object({ state: z.enum(['open', 'done', 'snoozed']), followUpOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  const r = await db.query(`UPDATE qera_email_items SET state = $3, follow_up_on = CASE WHEN $4::boolean THEN $5::date ELSE follow_up_on END WHERE user_id = $1 AND message_id = $2 RETURNING message_id`,
    [userId, id, b.data.state, b.data.followUpOn !== undefined, b.data.followUpOn ?? null]);
  if (!r.length) throw notFound('There is no such email.');
}

/** Turns an email's commitment or follow-up into an assignment. */
export async function assignEmail(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = person(ctx);
  const b = z.object({ title: z.string().trim().min(2).max(200).optional(), dueOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional() }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  const e = (await db.query<{ subject: string; from_name: string; from_email: string; commitments: string[]; follow_up_on: string | null }>(`SELECT subject, from_name, from_email, commitments, to_char(follow_up_on, 'YYYY-MM-DD') AS follow_up_on FROM qera_email_items WHERE user_id = $1 AND message_id = $2`, [userId, id]))[0];
  if (!e) throw notFound('There is no such email.');
  const title = b.data.title ?? (e.commitments[0]?.replace(/^(Promised|Asked of you): /, '') || `Reply to ${e.from_name || e.from_email}: ${e.subject}`).slice(0, 200);
  const item = (await db.query<{ id: string }>(`INSERT INTO qera_life_items (user_id, kind, title, notes, due_at, source) VALUES ($1, 'task', $2, $3, ($4::date + time '09:00'), 'qera') RETURNING id`,
    [userId, title, `From an email from ${e.from_name || e.from_email}: “${e.subject}”`, b.data.dueOn ?? e.follow_up_on]))[0]!.id;
  await db.query(`UPDATE qera_email_items SET state = 'assigned', life_item_id = $3 WHERE user_id = $1 AND message_id = $2`, [userId, id, item]);
  return { lifeItemId: item };
}

async function compose(db: Db, providers: Partial<Record<ProviderName, LlmProvider>>, userId: string, prompt: string): Promise<string | null> {
  const s = await loadSettings(db);
  if (!s.llmEnabled) return null;
  for (const name of s.providerOrder) {
    const p = providers[name], model = s.models[name] ?? '';
    if (!p) continue;
    try {
      const out = await p.complete({ model, system: 'You are QÉRA, the user’s Chief of Staff. Draft a short, courteous email reply in the user’s voice. Use only the facts given; never invent dates, prices or promises. Return only the body, no subject line.', messages: [{ role: 'user', text: prompt }], tools: [], maxTokens: 400, timeoutMs: 20_000 });
      await db.query(`INSERT INTO qera_model_calls (user_id, provider, model, ok, input_tokens, output_tokens, cost_micro, tool) VALUES ($1, $2, $3, true, $4, $5, $6, 'email_draft')`, [userId, name, model, out.inputTokens, out.outputTokens, costMicro(name, model, out.inputTokens, out.outputTokens)]).catch(() => undefined);
      if (out.text) return out.text.trim();
    } catch { /* the next provider, or the template */ }
  }
  return null;
}

/** A reply drafted with QÉRA, in the user's style; stays in QÉRA until approved. */
export async function draftReply(db: Db, ctx: RequestContext, providers: Partial<Record<ProviderName, LlmProvider>>, id: string, body: unknown) {
  const { userId } = person(ctx);
  const b = z.object({ intent: z.string().trim().max(500).default('') }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  const e = (await db.query<{ subject: string; snippet: string; from_name: string; from_email: string; thread_id: string }>(`SELECT subject, snippet, from_name, from_email, thread_id FROM qera_email_items WHERE user_id = $1 AND message_id = $2`, [userId, id]))[0];
  if (!e) throw notFound('There is no such email.');
  const style = (await db.query<{ label: string }>(`SELECT label FROM qera_memory WHERE user_id = $1 AND (label ILIKE '%tone%' OR label ILIKE '%style%' OR label ILIKE '%sign%') LIMIT 3`, [userId]).catch(() => [])).map((x) => x.label).join('; ');
  const first = (e.from_name || '').split(' ')[0] || 'there';
  const written = await compose(db, (providers ?? {}), userId, `Email from ${e.from_name || e.from_email}. Subject: ${e.subject}. What they wrote (start): ${e.snippet}\nWhat the user wants to say: ${b.data.intent || 'a helpful reply acknowledging and answering'}.${style ? `\nThe user's style: ${style}.` : ''}`);
  const text = written ?? `Dear ${first},\n\nThank you for your message${e.subject ? ` about “${e.subject}”` : ''}. ${b.data.intent ? `${b.data.intent.replace(/[.\s]*$/, '.')}` : 'I will come back to you shortly.'}\n\nKind regards`;
  const subject = /^re:/i.test(e.subject) ? e.subject : `Re: ${e.subject}`;
  const draft = (await db.query<{ id: string }>(`INSERT INTO qera_email_drafts (user_id, message_id, thread_id, to_email, subject, body) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`, [userId, id, e.thread_id, e.from_email, subject.slice(0, 300), text]))[0]!.id;
  return { id: draft, to: e.from_email, subject, body: text, status: 'draft', aiWritten: Boolean(written) };
}

export async function editDraft(db: Queryable, ctx: RequestContext, id: string, body: unknown) {
  const { userId } = person(ctx);
  const b = z.object({ subject: z.string().trim().min(1).max(300).optional(), body: z.string().trim().min(1).max(10000).optional(), discard: z.boolean().optional() }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  const r = await db.query(`UPDATE qera_email_drafts SET subject = coalesce($3, subject), body = coalesce($4, body), status = CASE WHEN $5 THEN 'discarded' ELSE status END WHERE id::text = $2 AND user_id = $1 AND status = 'draft' RETURNING id`,
    [userId, id, b.data.subject ?? null, b.data.body ?? null, b.data.discard === true]);
  if (!r.length) throw notFound('There is no such draft.');
}

/** The user's approval: the draft is saved to their Gmail drafts, for them to send. QÉRA does not send it. */
export async function approveDraft(db: Db, ctx: RequestContext, cfg: GoogleConfig | null, id: string) {
  const { userId } = person(ctx);
  if (!cfg) throw notConfigured();
  const d = (await db.query<{ to_email: string; subject: string; body: string; thread_id: string; status: string; message_id: string | null }>(`SELECT to_email, subject, body, thread_id, status, message_id FROM qera_email_drafts WHERE id::text = $2 AND user_id = $1`, [userId, id]))[0];
  if (!d) throw notFound('There is no such draft.');
  if (d.status !== 'draft') throw conflict('This draft is already in Gmail.');
  const t = await token(db, cfg, userId);
  if (!t?.gmail) throw new HttpError(409, 'Connect Gmail first (Profile, then Connected accounts).');
  const raw = Buffer.from([`To: ${d.to_email}`, `Subject: ${d.subject.replace(/[\r\n]+/g, ' ')}`, 'Content-Type: text/plain; charset="UTF-8"', '', d.body].join('\r\n'), 'utf8').toString('base64url');
  const res = await f(cfg)(`${GMAIL}/drafts`, { method: 'POST', headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ message: { raw, ...(d.thread_id ? { threadId: d.thread_id } : {}) } }) });
  const out = await res.json();
  if (res.status !== 200) throw new HttpError(502, 'Gmail did not accept the draft. Please try again.');
  await db.query(`UPDATE qera_email_drafts SET status = 'saved_to_gmail', gmail_draft_id = $3, approved_at = now() WHERE id::text = $2 AND user_id = $1`, [userId, id, String(out.id ?? '')]);
  if (d.message_id) await db.query(`UPDATE qera_email_items SET state = 'done' WHERE user_id = $1 AND message_id = $2`, [userId, d.message_id]);
  await audit(db, userId, 'qera.gmail.draft_saved', 'user', userId, { draft: id });
  return { saved: true };
}

/* ---------- Agenda ---------- */

export async function agenda(db: Db, ctx: RequestContext, cfg: GoogleConfig | null, today: string, emailDays: number) {
  const { userId } = person(ctx);
  await syncIfDue(db, cfg, userId, today, emailDays);
  const from = new Date(`${today}T00:00:00Z`), to = new Date(from.getTime() + 8 * 86_400_000);
  const events = (await db.query<{ uid: string; starts_at: string; ends_at: string | null; all_day: boolean; title: string; location: string; attendees: string[] | null }>(
    `SELECT uid, starts_at, ends_at, all_day, title, location, attendees FROM calendar_events WHERE user_id = $1 AND starts_at >= $2 AND starts_at < $3 ORDER BY starts_at`, [userId, from.toISOString(), to.toISOString()]))
    .map((e) => ({ id: e.uid, title: e.title || 'Busy', startsAt: new Date(e.starts_at).toISOString(), endsAt: e.ends_at ? new Date(e.ends_at).toISOString() : null, allDay: e.all_day, location: e.location, attendees: e.attendees ?? [], source: e.uid.startsWith('google:') ? 'google' : 'calendar' }));
  const conflicts = findConflicts(events).map((c) => ({ a: c.a.title, b: c.b.title, at: c.b.startsAt }));
  // Meeting preparation: who is coming, what they have written lately, and what QÉRA remembers about them.
  const upcoming = events.filter((e) => !e.allDay && Date.parse(e.startsAt) > Date.now()).slice(0, 3);
  const prep = [];
  for (const e of upcoming) {
    const mails = e.attendees.length ? await db.query<{ subject: string; from_name: string }>(`SELECT subject, from_name FROM qera_email_items WHERE user_id = $1 AND lower(from_email) = ANY($2::text[]) ORDER BY received_at DESC LIMIT 3`, [userId, e.attendees.map((a) => a.toLowerCase())]) : [];
    const names = e.attendees.map((a) => a.split('@')[0]!.split(/[._-]/)[0]!).filter((n) => n.length > 2);
    const remembered = names.length ? await db.query<{ label: string }>(`SELECT label FROM qera_memory WHERE user_id = $1 AND label ~* $2 LIMIT 3`, [userId, names.join('|')]).catch(() => []) : [];
    const tasks = names.length || e.title ? await db.query<{ title: string }>(`SELECT title FROM qera_life_items WHERE user_id = $1 AND status <> 'done' AND title ~* $2 LIMIT 3`, [userId, [...names, ...e.title.split(/\s+/).filter((w) => w.length > 4)].map((w) => w.replace(/[^\w]/g, '')).filter(Boolean).join('|') || '^$']).catch(() => []) : [];
    prep.push({ id: e.id, title: e.title, startsAt: e.startsAt, location: e.location, attendees: e.attendees, recentEmails: mails.map((m) => `${m.from_name}: ${m.subject}`), remembered: remembered.map((m) => m.label), openTasks: tasks.map((t) => t.title) });
  }
  const requests = await db.query(`SELECT id, title, starts_at AS "startsAt", ends_at AS "endsAt", location, attendees, notes, status, conflicts FROM qera_agenda_requests WHERE user_id = $1 AND status = 'proposed' ORDER BY starts_at`, [userId]);
  return { connection: await status(db, ctx, cfg), events, conflicts, prep, requests };
}

/** QÉRA proposes a meeting; nothing is created until the user approves. */
export async function proposeMeeting(db: Queryable, ctx: RequestContext, body: unknown) {
  const { userId } = person(ctx);
  const b = z.object({ title: z.string().trim().min(1).max(200), startsAt: z.iso.datetime({ offset: true }), endsAt: z.iso.datetime({ offset: true }), location: z.string().trim().max(200).default(''),
    attendees: z.array(z.email()).max(20).default([]), notes: z.string().trim().max(1000).default('') }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  if (Date.parse(b.data.endsAt) <= Date.parse(b.data.startsAt)) throw validation([{ path: ['endsAt'], message: 'The meeting ends before it starts.' }]);
  const clash = await db.query<{ title: string }>(`SELECT title FROM calendar_events WHERE user_id = $1 AND NOT all_day AND starts_at < $3 AND coalesce(ends_at, starts_at + interval '1 hour') > $2`, [userId, b.data.startsAt, b.data.endsAt]);
  const id = (await db.query<{ id: string }>(`INSERT INTO qera_agenda_requests (user_id, title, starts_at, ends_at, location, attendees, notes, conflicts) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [userId, b.data.title, b.data.startsAt, b.data.endsAt, b.data.location, b.data.attendees, b.data.notes, clash.length]))[0]!.id;
  return { id, conflicts: clash.map((c) => c.title || 'Busy') };
}

export async function decideMeeting(db: Db, ctx: RequestContext, cfg: GoogleConfig | null, id: string, body: unknown) {
  const { userId } = person(ctx);
  const b = z.object({ decision: z.enum(['approve', 'cancel']) }).safeParse(body ?? {});
  if (!b.success) throw validation(b.error.issues);
  const m = (await db.query<{ title: string; starts_at: string; ends_at: string; location: string; attendees: string[]; notes: string; status: string }>(`SELECT title, starts_at, ends_at, location, attendees, notes, status FROM qera_agenda_requests WHERE id::text = $2 AND user_id = $1`, [userId, id]))[0];
  if (!m) throw notFound('There is no such meeting.');
  if (m.status !== 'proposed') throw conflict('That meeting has already been decided.');
  if (b.data.decision === 'cancel') { await db.query(`UPDATE qera_agenda_requests SET status = 'cancelled', decided_at = now() WHERE id::text = $1`, [id]); return { created: false }; }
  if (!cfg) throw notConfigured();
  const t = await token(db, cfg, userId);
  if (!t?.calendar) throw new HttpError(409, 'Connect Google Calendar first (Profile, then Connected accounts).');
  const res = await f(cfg)(`${CAL}/events?sendUpdates=${m.attendees.length ? 'all' : 'none'}`, { method: 'POST', headers: { authorization: `Bearer ${t.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ summary: m.title, location: m.location || undefined, description: m.notes || undefined, start: { dateTime: new Date(m.starts_at).toISOString() }, end: { dateTime: new Date(m.ends_at).toISOString() }, attendees: m.attendees.map((email) => ({ email })) }) });
  const out = await res.json();
  if (res.status !== 200) throw new HttpError(502, 'Google Calendar did not accept the meeting. Please try again.');
  await db.query(`UPDATE qera_agenda_requests SET status = 'created', google_event_id = $2, decided_at = now() WHERE id::text = $1`, [id, String(out.id ?? '')]);
  await db.query(`INSERT INTO calendar_events (user_id, uid, starts_at, ends_at, title, location, attendees) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING`, [userId, `google:${out.id}`, m.starts_at, m.ends_at, m.title, m.location, m.attendees]);
  await audit(db, userId, 'qera.calendar.event_created', 'user', userId, { request: id, attendees: m.attendees.length });
  return { created: true };
}
