/**
 * QÉRA as one Chief of Staff: the seven launch capabilities working together.
 *
 * - The Daily Brief (Today) is for everyone with a QÉRA account, member or not: their calendar (Agenda), what needs
 *   them in their email (Communications), what is due and waiting for a yes (Delegate), what QÉRA remembers (Memory)
 *   and what it would suggest (Concierge). Members get Quintara's bookings and privileges on top.
 * - Assignments gathers everything QÉRA is carrying for the user: tasks, follow-ups from email, multi-step
 *   instructions, problems being resolved, reminders, and every approval waiting on them.
 * - Each part appears only when its capability is on for the person; nothing paused is computed.
 */
import type { ChiefDashboard, CosApproval, CosLine } from '@quintara/domain';
import type { RequestContext } from './context.ts';
import type { Db } from './db.ts';
import { myFeatures } from './features.ts';
import * as google from './google.ts';
import { person } from './platform.ts';
import { getDashboard, guestOpportunities } from './qera-cos.ts';
import { localNow, marketNow } from './time.ts';

const hm = (iso: string, zone: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: zone }).format(new Date(iso));
const longDate = (zone: string) => new Intl.DateTimeFormat('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone }).format(new Date());

export interface BriefExtras {
  communications: { connected: boolean; urgent: { id: string; from: string; subject: string; snippet: string }[]; needsReply: number; commitments: { id: string; text: string; from: string; followUpOn: string | null }[] } | null;
  conflicts: { a: string; b: string; at: string }[];
  nextMeeting: { title: string; at: string; attendees: string[]; recentEmails: string[]; remembered: string[]; openTasks: string[] } | null;
  google: { configured: boolean; connected: boolean; gmail: boolean; calendar: boolean };
  features: Record<string, boolean>;
  planName: string;
}

/** The Daily Brief. */
export async function dailyBrief(db: Db, ctx: RequestContext, cfg: google.GoogleConfig | null): Promise<ChiefDashboard & BriefExtras> {
  const { userId, member } = person(ctx);
  const mine = await myFeatures(db, ctx);
  const on = mine.features;
  const now = await marketNow(db, ctx.marketId);
  const zone = now.zone;
  if (on.agenda || on.communications) await google.syncIfDue(db, cfg, userId, now.today, mine.limits.emailDays);

  const base: ChiefDashboard = member ? await getDashboard(db, ctx) : await nonMemberDashboard(db, ctx, zone);

  // Tasks and responsibilities that are due (Delegate), for members too.
  const due = await db.query<{ id: string; title: string; due_at: string | null; kind: string }>(`SELECT id, title, due_at, kind FROM qera_life_items WHERE user_id = $1 AND status = 'open' AND due_at IS NOT NULL AND due_at < now() + interval '1 day' ORDER BY due_at LIMIT 6`, [userId]);
  const lifeLines: CosLine[] = due.map((d) => ({ id: `l-${d.id}`, title: d.title, detail: d.due_at && Date.parse(d.due_at) < Date.now() ? 'Overdue' : `Due ${d.due_at ? hm(new Date(d.due_at).toISOString(), zone) : 'today'}`, status: 'awaiting_you', href: '/qera/assignments' }));
  if (on.delegate) base.priorities = [...lifeLines, ...base.priorities.filter((p) => !lifeLines.some((l) => l.id === p.id))].slice(0, 8);

  // Approvals that come from the launch capabilities: meetings to create, replies to save, instructions to start.
  const [meetings, drafts, commands] = await Promise.all([
    on.agenda ? db.query<{ id: string; title: string; starts_at: string; conflicts: number }>(`SELECT id, title, starts_at, conflicts FROM qera_agenda_requests WHERE user_id = $1 AND status = 'proposed' ORDER BY starts_at LIMIT 5`, [userId]) : Promise.resolve([]),
    on.communications ? db.query<{ id: string; subject: string; to_email: string }>(`SELECT id, subject, to_email FROM qera_email_drafts WHERE user_id = $1 AND status = 'draft' ORDER BY created_at DESC LIMIT 5`, [userId]) : Promise.resolve([]),
    on.command ? db.query<{ id: string; title: string }>(`SELECT id, title FROM qera_commands WHERE user_id = $1 AND status = 'proposed' ORDER BY created_at DESC LIMIT 5`, [userId]) : Promise.resolve([]),
  ]);
  const approvals: CosApproval[] = [
    ...meetings.map((m) => ({ id: m.id, source: 'proposal' as const, eyebrow: 'Agenda · a meeting to create', title: m.title, detail: `${hm(new Date(m.starts_at).toISOString(), zone)}${m.conflicts ? ` · clashes with ${m.conflicts} event${m.conflicts > 1 ? 's' : ''}` : ''}. Created in your calendar only when you approve.`, facts: [] as [string, string][], items: [] })),
    ...drafts.map((d) => ({ id: d.id, source: 'proposal' as const, eyebrow: 'Communications · a reply to approve', title: d.subject, detail: `To ${d.to_email}. Saved to your Gmail drafts only when you approve; you send it.`, facts: [] as [string, string][], items: [] })),
    ...commands.map((c) => ({ id: c.id, source: 'proposal' as const, eyebrow: 'Assignments · an instruction to start', title: c.title, detail: 'Each step waits for your yes.', facts: [] as [string, string][], items: [] })),
  ];
  base.attention = [...base.attention, ...approvals];

  // Communications: what is urgent, what needs a reply, what was promised.
  let communications: BriefExtras['communications'] = null;
  let gstate = { configured: Boolean(cfg), connected: false, gmail: false, calendar: false };
  if (on.agenda || on.communications) {
    const g = await google.status(db, ctx, cfg);
    gstate = { configured: g.configured, connected: g.connected, gmail: g.gmail, calendar: g.calendar };
  }
  if (on.communications && gstate.gmail) {
    const items = await db.query<{ message_id: string; from_name: string; from_email: string; subject: string; snippet: string; urgent: boolean; needs_reply: boolean; commitments: string[]; follow_up_on: string | null }>(
      `SELECT message_id, from_name, from_email, subject, snippet, urgent, needs_reply, commitments, to_char(follow_up_on, 'YYYY-MM-DD') AS follow_up_on FROM qera_email_items
       WHERE user_id = $1 AND state = 'open' AND received_at > now() - ($2 || ' days')::interval ORDER BY urgent DESC, received_at DESC LIMIT 40`, [userId, String(mine.limits.emailDays)]);
    communications = {
      connected: true,
      urgent: items.filter((i) => i.urgent).slice(0, 4).map((i) => ({ id: i.message_id, from: i.from_name || i.from_email, subject: i.subject, snippet: i.snippet.slice(0, 160) })),
      needsReply: items.filter((i) => i.needs_reply).length,
      commitments: items.flatMap((i) => i.commitments.map((c) => ({ id: i.message_id, text: c, from: i.from_name || i.from_email, followUpOn: i.follow_up_on }))).slice(0, 5),
    };
  } else if (on.communications) communications = { connected: false, urgent: [], needsReply: 0, commitments: [] };

  // Agenda: today's clashes and the next meeting, prepared.
  let conflicts: BriefExtras['conflicts'] = [], nextMeeting: BriefExtras['nextMeeting'] = null;
  if (on.agenda) {
    const a = await google.agenda(db, ctx, cfg, now.today, mine.limits.emailDays);
    conflicts = a.conflicts.filter((c) => c.at.slice(0, 10) === now.today || localNow(zone, new Date(c.at)).today === now.today);
    const p = a.prep.find((x) => localNow(zone, new Date(x.startsAt)).today === now.today);
    if (p) nextMeeting = { title: p.title, at: hm(p.startsAt, zone), attendees: p.attendees, recentEmails: p.recentEmails, remembered: p.remembered, openTasks: p.openTasks };
  }

  // The briefing in words, from what is really there.
  const extra = [
    communications?.urgent.length ? `${communications.urgent.length === 1 ? 'One email looks' : `${communications.urgent.length} emails look`} urgent.` : '',
    communications && communications.needsReply ? `${communications.needsReply} ${communications.needsReply === 1 ? 'email is' : 'emails are'} waiting for a reply.` : '',
    conflicts.length ? `${conflicts.length === 1 ? 'Two meetings overlap' : `${conflicts.length} clashes`} today.` : '',
    lifeLines.length ? `${lifeLines.length} ${lifeLines.length === 1 ? 'responsibility is' : 'responsibilities are'} due.` : '',
    nextMeeting ? `I have prepared you for ${nextMeeting.title} at ${nextMeeting.at}.` : '',
  ].filter(Boolean).join(' ');
  if (extra) base.briefing = `${base.briefing} ${extra}`.trim();
  base.stats = { ...base.stats, priorities: base.priorities.length, awaiting: base.attention.length };
  if (!on.lifestyle && !on.concierge) base.opportunities = [];

  return { ...base, communications, conflicts, nextMeeting, google: gstate, features: on, planName: mine.planName };
}

/** The brief's frame for someone using QÉRA without Quintara membership. */
async function nonMemberDashboard(db: Db, ctx: RequestContext, zone: string): Promise<ChiefDashboard> {
  const { userId } = person(ctx);
  const local = localNow(zone);
  const name = (await db.query<{ full_name: string | null }>(`SELECT coalesce(p.full_name, g.full_name) AS full_name FROM users u LEFT JOIN profiles p ON p.user_id = u.id LEFT JOIN guest_accounts g ON g.user_id = u.id WHERE u.id = $1`, [userId]).catch(() => []))[0]?.full_name ?? '';
  const city = (await db.query<{ name: string }>('SELECT name FROM markets WHERE id = $1', [ctx.marketId]))[0]?.name ?? '';
  const start = new Date(`${local.today}T00:00:00Z`); const end = new Date(start.getTime() + 2 * 86_400_000);
  const events = await db.query<{ uid: string; starts_at: string; all_day: boolean; title: string; location: string }>(`SELECT uid, starts_at, all_day, title, location FROM calendar_events WHERE user_id = $1 AND starts_at >= $2 AND starts_at < $3 ORDER BY starts_at`, [userId, start.toISOString(), end.toISOString()]);
  const todays = events.filter((e) => localNow(zone, new Date(e.starts_at)).today === local.today);
  const meetings: CosLine[] = todays.map((e, i) => ({ id: `m${i}`, title: e.title || 'Busy', detail: e.location, status: 'in_calendar', href: '/qera/calendar', when: e.all_day ? null : hm(new Date(e.starts_at).toISOString(), zone) }));
  const cases = await db.query<{ id: string; title: string; status: string }>(`SELECT id, title, status FROM qera_cases WHERE user_id = $1 AND status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 5`, [userId]).catch(() => []);
  const done = await db.query<{ id: string; title: string }>(`SELECT id, title FROM qera_life_items WHERE user_id = $1 AND status = 'done' AND done_at > now() - interval '7 days' ORDER BY done_at DESC LIMIT 5`, [userId]);
  const first = name.split(' ')[0] ?? '';
  const greeting = `${local.hour < 12 ? 'Good morning' : local.hour < 17 ? 'Good afternoon' : 'Good evening'}${first ? `, ${first}` : ''}.`;
  return {
    greeting, dateLabel: longDate(zone), city, time: hm(new Date().toISOString(), zone),
    daypart: local.hour < 5 || local.hour >= 20 ? 'night' : local.hour < 9 ? 'dawn' : local.hour < 17 ? 'day' : 'dusk',
    briefing: meetings.length ? `You have ${meetings.length === 1 ? 'one meeting' : `${meetings.length} meetings`} today${meetings[0]?.when ? `, the first at ${meetings[0].when}` : ''}.` : 'Your calendar is clear today.',
    briefingMore: null, stats: { priorities: 0, meetings: meetings.length, active: cases.length, awaiting: 0 },
    attention: [], priorities: [], meetings, calendarConnected: events.length > 0,
    handling: cases.map((c) => ({ id: c.id, title: c.title, detail: 'Being resolved', status: 'awaiting_partner', href: '/qera/resolve' })),
    completed: done.map((d) => ({ id: d.id, title: d.title, detail: 'Done', status: 'confirmed', href: '/qera/assignments' })),
    opportunities: await guestOpportunities(db, ctx).catch(() => []), plan: null, personalisationPaused: false,
  };
}

/** Assignments: everything QÉRA is carrying for the user, and what waits on their yes. */
export async function assignments(db: Db, ctx: RequestContext) {
  const { userId } = person(ctx);
  const mine = await myFeatures(db, ctx);
  const on = mine.features;
  const [tasks, commands, cases, reminders, followUps, meetings, drafts] = await Promise.all([
    db.query(`SELECT id, kind, title, notes, due_at AS "dueAt", status, source, recur FROM qera_life_items WHERE user_id = $1 AND status = 'open' AND programme IS NULL ORDER BY due_at NULLS LAST, created_at DESC LIMIT 100`, [userId]),
    on.command ? db.query(`SELECT id, title, instruction, status, created_at AS "createdAt" FROM qera_commands WHERE user_id = $1 AND status IN ('proposed', 'approved', 'in_progress') ORDER BY created_at DESC LIMIT 30`, [userId]) : Promise.resolve([]),
    on.resolve ? db.query(`SELECT id, title, status, urgency, created_at AS "createdAt" FROM qera_cases WHERE user_id = $1 AND status NOT IN ('completed', 'cancelled') ORDER BY created_at DESC LIMIT 30`, [userId]) : Promise.resolve([]),
    db.query(`SELECT id, text, remind_at AS "remindAt" FROM qera_reminders WHERE user_id = $1 AND status = 'scheduled' ORDER BY remind_at LIMIT 30`, [userId]).catch(() => []),
    on.communications ? db.query(`SELECT message_id AS id, from_name AS "fromName", from_email AS "fromEmail", subject, commitments, to_char(follow_up_on, 'YYYY-MM-DD') AS "followUpOn", needs_reply AS "needsReply"
      FROM qera_email_items WHERE user_id = $1 AND state = 'open' AND (cardinality(commitments) > 0 OR follow_up_on IS NOT NULL OR needs_reply) ORDER BY follow_up_on NULLS LAST, received_at DESC LIMIT 30`, [userId]) : Promise.resolve([]),
    on.agenda ? db.query(`SELECT id, title, starts_at AS "startsAt", ends_at AS "endsAt", attendees, conflicts FROM qera_agenda_requests WHERE user_id = $1 AND status = 'proposed' ORDER BY starts_at`, [userId]) : Promise.resolve([]),
    on.communications ? db.query(`SELECT id, to_email AS "to", subject, body FROM qera_email_drafts WHERE user_id = $1 AND status = 'draft' ORDER BY created_at DESC`, [userId]) : Promise.resolve([]),
  ]);
  const proposal = (await db.query(`SELECT id, summary FROM qera_proposals WHERE user_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [userId]).catch(() => []))[0] ?? null;
  return { tasks, commands, cases, reminders, followUps, approvals: { meetings, drafts, proposal }, features: on, plan: mine.plan };
}
