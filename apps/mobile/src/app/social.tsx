import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useAction, useResource } from '@quintara/app-core';
import { platformLabel, VARIANT_STATUS_LABEL } from '@quintara/domain';
import type { VariantStatus } from '@quintara/domain';
import { WEB_URL } from '@/web-link';
import { ActionError, Body, Button, confirmThen, Divider, Field, Heading, Muted, ResourceView, Row, Screen, Title } from '@/components/ui';

type R = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) : 'Not scheduled');

/**
 * QÉRA Social Studio on the phone: ask QÉRA to prepare, approve, publish what waits for you, and pause everything.
 * The full studio (calendar, editor, previews, library, analytics, brands) is on the web.
 */
export default function SocialScreen() {
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((n) => n + 1);
  const data = useResource((api) => api.qera<R>('GET', '/social'), [version]);
  const [text, setText] = useState('');
  const prepare = useAction(async (api, instruction: string) => api.qera<{ summary: string }>('POST', '/social/prepare', { instruction }));
  const [summary, setSummary] = useState<string | null>(null);
  const approve = useAction(async (api, postIds: string[]) => { await api.qera('POST', '/social/approve', { postIds }); return true; });
  const act = useAction(async (api, path: string) => { await api.qera('POST', path); return true; });
  const pause = useAction(async (api, paused: boolean) => { await api.qera('POST', '/social/settings/pause', { paused, reason: '' }); return true; });
  return (
    <Screen>
      <Title>Social Studio</Title>
      <Muted>QÉRA prepares your posts in your brand’s voice. Nothing is published beyond what you approve or authorise.</Muted>
      <ResourceView resource={data}>
        {(o) => {
          const label = (s: string) => VARIANT_STATUS_LABEL[s as VariantStatus] ?? s;
          const waiting = o.posts.filter((p: R) => p.status === 'pending_approval');
          const toPublish = o.variants.filter((v: R) => v.status === 'awaiting_user');
          const upcoming = o.variants.filter((v: R) => ['scheduled', 'processing', 'held'].includes(v.status)).sort((a: R, b: R) => String(a.scheduledAt).localeCompare(String(b.scheduledAt))).slice(0, 8);
          const attention = o.variants.filter((v: R) => ['failed', 'needs_action'].includes(v.status));
          const title = (postId: string) => { const p = o.posts.find((x: R) => x.id === postId); return p?.title || p?.body?.slice(0, 50) || 'Publication'; };
          return (
            <>
              <Row title={o.settings.paused ? 'Publishing is paused' : 'Publishing is on'} detail={o.settings.paused ? 'Nothing is published until you resume.' : 'Only what you approved or authorised goes out.'}
                trailing={<Button quiet={!o.settings.paused} label={o.settings.paused ? 'Resume' : 'Emergency pause'} busy={pause.pending} onPress={async () => { if (await pause.run(!o.settings.paused)) refresh(); }} />} />
              {!o.brands.length ? <Body>Create your brand profile and connect your accounts in Social Studio on the web first.</Body> : null}
              <Heading>Ask QÉRA</Heading>
              <Field label="What should QÉRA prepare?" value={text} onChangeText={setText} placeholder="Prepare my LinkedIn content for the next two weeks" multiline />
              <Button label="Prepare" busy={prepare.pending} disabled={text.trim().length < 4 || !o.brands.length} onPress={async () => { const r = await prepare.run(text); if (r) { setSummary(r.summary); setText(''); refresh(); } }} />
              {summary ? <Body>{summary}</Body> : null}
              <ActionError error={prepare.error ?? approve.error ?? act.error ?? pause.error} />

              <Heading>Waiting for your approval</Heading>
              {waiting.length ? <>
                {waiting.map((p: R) => <Row key={p.id} title={p.title || p.body.slice(0, 50)} detail={`${when(p.scheduledAt)}${p.sensitive?.length ? ` · sensitive: ${p.sensitive.join(', ')}` : ''}\n${p.body.slice(0, 140)}`} trailing={<Button quiet label="Approve" disabled={approve.pending} onPress={async () => { if (await approve.run([p.id])) refresh(); }} />} />)}
                {waiting.length > 1 ? <Button label={`Approve all ${waiting.length}`} busy={approve.pending} onPress={() => confirmThen('Approve the whole calendar?', 'QÉRA publishes these at their scheduled times, or reminds you to publish them (Level 1).', 'Approve all', () => { void approve.run(waiting.map((p: R) => p.id)).then((ok) => { if (ok) refresh(); }); })} /> : null}
              </> : <Muted>Nothing is waiting for you.</Muted>}

              {toPublish.length ? <><Heading>Ready for you to publish</Heading>
                {toPublish.map((v: R) => <Row key={v.id} title={title(v.postId)} detail={`${platformLabel(v.platform)} · ${when(v.scheduledAt)}`} trailing={<Button quiet label="Publish" disabled={act.pending || o.settings.paused} onPress={() => confirmThen('Publish now?', `This is published to ${platformLabel(v.platform)}.`, 'Publish', () => { void act.run(`/social/posts/${v.postId}/publish`).then((ok) => { if (ok) refresh(); }); })} />} />)}</> : null}

              <Heading>Coming up</Heading>
              {upcoming.length ? upcoming.map((v: R) => <Row key={v.id} title={title(v.postId)} detail={`${platformLabel(v.platform)} · ${when(v.scheduledAt)} · ${label(v.status)}${v.sandbox ? ' · sandbox' : ''}`} />) : <Muted>Nothing scheduled.</Muted>}

              {attention.length ? <><Heading>Needs your attention</Heading>{attention.map((v: R) => <Row key={v.id} title={title(v.postId)} detail={`${platformLabel(v.platform)} · ${label(v.status)}${v.lastError ? `: ${v.lastError}` : ''}`} />)}</> : null}

              <Heading>Accounts</Heading>
              {o.accounts.length ? o.accounts.map((a: R) => <Row key={a.id} title={`${platformLabel(a.platform)} · ${a.displayName || a.handle}`} detail={`${a.status === 'connected' ? 'Healthy' : 'Reconnect on the web'}${a.mode === 'sandbox' ? ' · sandbox: simulated, never published' : ''}`} />) : <Muted>None connected.</Muted>}
              <Divider />
              <View><Button quiet label="Open the full Social Studio" onPress={() => void Linking.openURL(`${WEB_URL.replace(/\/$/, '')}/qera/social`)} /></View>
            </>
          );
        }}
      </ResourceView>
    </Screen>
  );
}
