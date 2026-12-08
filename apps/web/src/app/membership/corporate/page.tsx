'use client';

/** Quintara Corporate: an enquiry to the team. Terms are negotiated per company. */
import { useState } from 'react';
import { useAction } from '@quintara/app-core';
import { ActionError } from '@/components/states';

export default function CorporatePage() {
  const [f, setF] = useState({ company: '', name: '', email: '', people: 5, needs: '' });
  const [sent, setSent] = useState(false);
  const send = useAction(async (api) => { await api.call('POST', '/v1/memberships/corporate-enquiry', f); setSent(true); return true; });
  return (
    <div className="membership-page mx-sub">
      <p className="kick">Quintara Corporate</p>
      <h1>Your people, looked after in every city.</h1>
      <p className="lede">Corporate Passport packages, executive and employee memberships, visiting-executive programmes and delegations, with central billing, seat management and reporting. Private memberships for executives still follow individual admission.</p>
      {sent ? <p className="notice" role="status">Thank you. Our team will be in touch to understand what you need.</p> : (
        <form className="stack mx-buy" onSubmit={(e) => { e.preventDefault(); void send.run(); }}>
          <div className="grid-2"><label>Company<input required value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} /></label><label>Your name<input required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label></div>
          <div className="grid-2"><label>Work email<input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label><label>How many people<input type="number" min={1} value={f.people} onChange={(e) => setF({ ...f, people: Number(e.target.value) })} /></label></div>
          <label>What you need<textarea rows={4} value={f.needs} onChange={(e) => setF({ ...f, needs: e.target.value })} placeholder="Executives visiting each quarter; a delegation of twelve in March" /></label>
          <button className="btn" disabled={send.pending}>Send enquiry</button>
          <ActionError error={send.error} />
        </form>
      )}
    </div>
  );
}
