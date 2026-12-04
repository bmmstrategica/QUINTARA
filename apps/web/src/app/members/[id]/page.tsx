'use client';

import { Photo } from '@/components/media';
import { initialsOf, kindOf, toneOf } from '@/components/people';
import { LIcon } from '@/components/qera-lodestar';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAction, useResource } from '@quintara/app-core';
import { REPORT_REASON_LABELS, REPORT_REASONS } from '@quintara/domain';
import type { MemberProfile, ReportReason } from '@quintara/domain';
import { ActionError, ResourceView } from '@/components/states';

export default function MemberPage() {
  const { id } = useParams<{ id: string }>();
  const member = useResource((api) => api.getMember(id), [id]);
  return (
    <>
      <p className="person-back"><Link href="/members" className="backlink"><svg aria-hidden="true" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.5"><path d="M15 5l-7 7 7 7" /></svg>The Club</Link></p>
      <ResourceView resource={member}>{(profile) => <Profile profile={profile} onChanged={member.reload} />}</ResourceView>
    </>
  );
}

function Profile({ profile, onChanged }: { profile: MemberProfile; onChanged: () => void }) {
  const connect = useAction((api) => api.requestConnection(profile.id));
  const mine = useResource((api) => api.getMyProfile().then((p) => p.interests).catch(() => [] as string[]));
  const act = async () => { if (await connect.run()) onChanged(); };
  const first = profile.fullName.split(' ')[0];
  const shared = profile.interests.filter((i) => (mine.data ?? []).some((m) => m.toLowerCase() === i.toLowerCase()));
  return (
    <div className="pside">
      <div className={`ph r45 portrait tone-${toneOf(profile.id)}`} aria-hidden="true">{profile.avatarPath ? <Photo path={profile.avatarPath} sizes="(max-width: 760px) 100vw, 40vw" /> : initialsOf(profile.fullName)}</div>
      <div>
        <p className="kick">{[kindOf(profile), profile.industry !== kindOf(profile) ? profile.industry : ''].filter(Boolean).join(' · ')}</p>
        <h1 className="person-name">{profile.fullName}</h1>
        <p className="lede">{[profile.position, profile.company].filter(Boolean).join(', ')}{profile.city ? ` · ${profile.city}` : ''}</p>
        {profile.biography ? <p className="person-bio">“{profile.biography}”</p> : null}
        <dl className="facts-grid person-facts">
          <div><dt>Looking for</dt><dd>{profile.lookingFor || 'Not said'}</dd></div>
          <div><dt>Can offer</dt><dd>{profile.canOffer || 'Not said'}</dd></div>
          <div><dt>{shared.length ? 'Shared interests' : 'Interests'}</dt><dd>{(shared.length ? shared : profile.interests).join(', ') || 'Not said'}</dd></div>
        </dl>
        <ActionError error={connect.error} />
        <div className="row person-actions">
          {profile.connection === 'none' ? <button className="btn" disabled={connect.pending} onClick={act}>{connect.pending ? 'Sending' : 'Connect'}</button> : null}
          {profile.connection === 'incoming' ? <button className="btn" disabled={connect.pending} onClick={act}>{connect.pending ? 'Accepting' : 'Accept connection'}</button> : null}
          {profile.connection === 'requested' ? <span className="tag accent">Connection requested</span> : null}
          {profile.connection === 'connected' ? <><span className="tag positive"><LIcon name="check" />Connected</span><Link className="btn" href={`/messages/${profile.id}`}>Send a message</Link></> : null}
          <Link className="btn quiet" href={`/qera?ask=${encodeURIComponent(`Tell me about ${profile.fullName}`)}#qera-chat`}>Ask QÉRA about {first}</Link>
        </div>
        <p className="secure"><LIcon name="shield" /><span>{first}’s email and phone number are private.{profile.connection === 'connected' ? ' You can message each other here.' : ' Messaging opens once you are connected.'}</span></p>
        <Safety profile={profile} />
      </div>
    </div>
  );
}

/** Report a concern to staff, or block this member. Both are private to the member who does them. */
function Safety({ profile }: { profile: MemberProfile }) {
  const router = useRouter();
  const [reason, setReason] = useState<ReportReason>('unwanted_contact');
  const [detail, setDetail] = useState('');
  const [sent, setSent] = useState(false);
  const report = useAction(async (api) => { await api.reportMember(profile.id, { reason, detail }); return true; });
  const block = useAction(async (api) => { await api.blockMember(profile.id); return true; });
  const first = profile.fullName.split(' ')[0];
  return (
    <details style={{ marginTop: '1.5rem' }}>
      <summary>Safety</summary>
      {sent ? <p role="status">Your report is with the Quintara team. {first} is not told who reported them.</p> : (
        <form className="stack" style={{ maxWidth: '26rem', marginTop: '0.75rem' }} onSubmit={async (event) => { event.preventDefault(); if (await report.run()) setSent(true); }}>
          <label>Report a concern
            <select value={reason} onChange={(event) => setReason(event.target.value as ReportReason)}>
              {REPORT_REASONS.map((key) => <option key={key} value={key}>{REPORT_REASON_LABELS[key]}</option>)}
            </select>
          </label>
          <label>What happened (optional)<textarea value={detail} maxLength={1000} onChange={(event) => setDetail(event.target.value)} /></label>
          <ActionError error={report.error} />
          <div className="row"><button className="btn" disabled={report.pending}>{report.pending ? 'Sending' : 'Send report'}</button></div>
        </form>
      )}
      <ActionError error={block.error} />
      <p className="muted" style={{ fontSize: '0.9rem' }}>Blocking hides you from each other and ends any connection. {first} is not notified.</p>
      <button className="btn" disabled={block.pending} onClick={async () => { if (window.confirm(`Block ${profile.fullName}?`) && (await block.run())) router.push('/members'); }}>{block.pending ? 'Blocking' : `Block ${first}`}</button>
    </details>
  );
}
