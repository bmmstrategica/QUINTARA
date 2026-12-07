'use client';

/** Opens the Partner Portal from the link in Quintara's invitation email. The token is used once, then forgotten. */
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useAction, useSession } from '@quintara/app-core';
import { Sh } from '@/components/cos';
import { ActionError } from '@/components/states';

export default function JoinPortalPage() {
  const { session, guest, status } = useSession();
  const [token, setToken] = useState('');
  useEffect(() => { setToken(new URLSearchParams(window.location.search).get('token') ?? ''); }, []);
  const join = useAction((api, t: string) => api.qera<{ id: string; name: string }>('POST', '/partner/join', { token: t }));
  const signedIn = Boolean(session || guest);
  return (
    <div className="cos-page">
      <Sh kick="Quintara Partner Portal" title="QÉRA for partners." />
      <div className="cos-card">
        {!token ? <p>This link is missing its code. Open it again from the invitation email.</p>
          : status === 'ready' && !signedIn ? <>
            <p>Sign in with your account, or create a free one with the email address the invitation was sent to. Then open this link again.</p>
            <div className="cos-row wrap"><Link className="btn green small" href="/sign-in">Sign in</Link><Link className="btn quiet small" href="/join">Create a free account</Link></div>
          </> : <>
            <p>Open the portal for your business. The link works once, and only Quintara can invite.</p>
            <button type="button" className="btn green" disabled={join.pending || !signedIn} onClick={async () => { const p = await join.run(token); if (p) window.location.assign('/qera/partner'); }}>{join.pending ? 'Opening' : 'Open my Partner Portal'}</button>
            <ActionError error={join.error} />
          </>}
      </div>
    </div>
  );
}
