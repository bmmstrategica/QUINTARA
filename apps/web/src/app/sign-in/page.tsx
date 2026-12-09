'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from '@quintara/app-core';
import { ApiError } from '@quintara/app-core';
import { Emblem, Wordmark } from '@/components/logo';

/**
 * Sign in with an email address and password, or with a one-time code sent to the address (for anyone without a
 * password, or who has forgotten it). Two-factor follows where the person has turned it on.
 */
export default function SignInPage() {
  const router = useRouter();
  const { signIn, signInWithPassword, authMethod, requestCode } = useSession();
  // Production opens on the password; a development build (the address alone signs in) opens on the other way.
  const [chosen, setMode] = useState<'password' | 'code' | null>(null);
  const mode = chosen ?? (authMethod === 'dev' ? 'code' : 'password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  // With codes (production): first the address, then the code sent to it.
  const [codeSent, setCodeSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  // The same message, also as a notice that pops in at the top of the screen, so it cannot be missed.
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => { if (!toast) return; const t = window.setTimeout(() => setToast(null), 7000); return () => window.clearTimeout(t); }, [toast]);
  const validEmail = () => { if (!/^\S+@\S+\.\S+$/.test(email.trim())) throw new ApiError('validation', 'Enter a valid email address.'); };

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      validEmail();
      if (mode === 'password') {
        if (!password) throw new ApiError('validation', 'Enter your password.');
        await signInWithPassword(email.trim(), password);
      } else {
        if (authMethod === 'code' && !codeSent) {
          await requestCode(email.trim());
          setCodeSent(true);
          setPending(false);
          return;
        }
        await signIn(email.trim(), authMethod === 'code' ? code.trim() : undefined);
      }
      // Back to where the person came from (a page on this site only), or home.
      const next = new URLSearchParams(window.location.search).get('next');
      router.push(next && /^\/[A-Za-z0-9/_?=&.-]*$/.test(next) && !next.startsWith('//') ? next : '/');
    } catch (caught) {
      const message = caught instanceof ApiError
        ? (caught.code === 'unauthenticated' && !caught.message ? 'The email address or password is not correct, or there is no account with this email address.' : caught.message)
        : 'Sign-in failed. Check your connection and try again.';
      setError(message);
      if (caught instanceof ApiError && (caught.code === 'unauthenticated' || /too many/i.test(caught.message))) setToast(message);
      setPending(false);
    }
  }

  const switchTo = (next: 'password' | 'code') => { setMode(next); setCodeSent(false); setCode(''); setPassword(''); setError(null); };

  return (
    <div className="split centred">
      {toast ? (
        <div className="auth-toast" role="alert" aria-live="assertive">
          <span className="auth-toast-mark" aria-hidden="true">!</span>
          <div><b>We could not sign you in</b><p>{toast}</p><p className="auth-toast-help">No account yet? <Link href="/join">Create a guest account</Link> or <Link href="/apply">apply for membership</Link>.</p></div>
          <button type="button" className="auth-toast-x" aria-label="Close" onClick={() => setToast(null)}>×</button>
        </div>
      ) : null}
      <div>
        <Emblem className="auth-mark" />
        <Wordmark className="auth-word" />
        <h2>Welcome back</h2>
        <p className="lede" style={{ marginTop: '1rem' }}>
          {mode === 'password' ? 'Members and guests sign in with their email address and password.' : authMethod === 'code' ? 'Sign in with your email address and a one-time code we send to it.' : 'Members and guests sign in with their email address.'}
        </p>
        {mode === 'password' ? <p className="muted">No password yet? Sign in with a code by email, then add one under You, in Settings.</p> : null}
        {authMethod === 'dev' && mode === 'code' ? <p className="notice">Development build: the email address alone signs you in. In production a one-time code is sent to the address.</p> : null}
      </div>
      <form className="stack" onSubmit={submit} noValidate aria-label="Sign in">
        <div className="seg" role="group" aria-label="How to sign in">
          <button type="button" aria-pressed={mode === 'password'} onClick={() => switchTo('password')}>Password</button>
          <button type="button" aria-pressed={mode === 'code'} onClick={() => switchTo('code')}>Code by email</button>
        </div>
        <label>
          Email
          <input type="email" autoComplete={mode === 'password' ? 'username' : 'email'} value={email} readOnly={codeSent} onChange={(event) => setEmail(event.target.value)} aria-invalid={error && !codeSent ? true : undefined} aria-describedby={error ? 'sign-in-error' : undefined} required />
        </label>
        {mode === 'password' ? (
          <label>
            Password
            <input type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby={error ? 'sign-in-error' : undefined} />
          </label>
        ) : null}
        {codeSent ? (
          <>
            <p className="muted" style={{ margin: 0 }} role="status">If {email.trim()} has a Quintara account, a six-digit code is on its way. It works for ten minutes.</p>
            <label>
              Code
              <input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ''))} aria-invalid={error ? true : undefined} aria-describedby={error ? 'sign-in-error' : undefined} autoFocus />
            </label>
          </>
        ) : null}
        {error ? <span className="field-error" id="sign-in-error">{error}</span> : null}
        <button className="btn full" disabled={pending || (codeSent && code.length !== 6)}>{pending ? 'One moment' : mode === 'code' && authMethod === 'code' && !codeSent ? 'Send me a code' : 'Sign in'}</button>
        {mode === 'password' ? <button type="button" className="link" onClick={() => switchTo('code')}>Forgotten your password? Use a code by email</button> : null}
        {codeSent ? <button type="button" className="btn quiet full" disabled={pending} onClick={() => { setCodeSent(false); setCode(''); setError(null); }}>Use another address</button> : null}
        <p className="muted small auth-links">New here? <Link href="/join">Create a guest account</Link> or <Link href="/apply">apply for membership</Link></p>
        <p className="muted small auth-links"><a href="https://quintaralifestyle.com" target="_blank" rel="noopener noreferrer">About Quintara</a></p>
      </form>
    </div>
  );
}
