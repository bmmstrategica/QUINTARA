'use client';

/**
 * The Executive Group Chat: who is in it. Only the Super Administrator adds and removes people; the room itself is in
 * the web app under The Club, and only its members can see it, or that it exists. Staff do not read it from here.
 */
import { useState } from 'react';
import { COMPANY_DEPARTMENTS } from '@quintara/domain';
import { Icon } from '@/components/shell';
import { Loaded, useAdmin, useLoad, useRun } from '@/lib/admin';

interface Row { userId: string; name: string; email: string; title: string; division: string; addedAt: string }

export default function ExecutivePage() {
  const { api, session } = useAdmin();
  const isSuper = session.roles.includes('admin');
  const list = useLoad((a) => (isSuper ? a.call<Row[]>('GET', '/executive/members') : Promise.resolve([] as Row[])), [isSuper]);
  const { run, pending, error } = useRun();
  const [added, setAdded] = useState<string | null>(null);
  if (!isSuper) return <><div className="ph"><div><p className="kick">The Club</p><h1>Executive Group Chat</h1><p className="lede">Only the Super Administrator manages who is in the Executive Group.</p></div></div></>;
  return (
    <>
      <div className="ph">
        <div><p className="kick">The Club · private</p><h1>Executive Group Chat</h1><p className="lede">A private room in the web app, under The Club, for the people you add here: the work in conversation, photographs, and the KPIs of each division. Nobody else sees it, or that it exists.</p></div>
      </div>
      <div className="two">
        <section className="card">
          <div className="card-h"><span className="mark"><Icon name="plus" /></span><h3>Add someone</h3></div>
          <p className="muted small">They need a Quintara account (a member, or a free guest account) with this email address. They are told, and find the room under The Club.</p>
          <form className="form" onSubmit={(e) => { e.preventDefault(); const form = e.currentTarget; const f = new FormData(form); const email = String(f.get('email') ?? '');
            void run(async () => { await api.call('POST', '/executive/members', { email, title: f.get('title'), division: f.get('division') }); setAdded(email); form.reset(); }, list.reload); }}>
            <label style={{ gridColumn: '1 / -1' }}>Email address<input name="email" type="email" required maxLength={200} placeholder="name@company.com" /></label>
            <label>Title<input name="title" maxLength={80} placeholder="Chief Financial Officer" /></label>
            <label>Division<select name="division" defaultValue="Executive">{COMPANY_DEPARTMENTS.map((d) => <option key={d}>{d}</option>)}</select></label>
            <div className="row"><button className="btn sm" disabled={pending}>Add to the group</button></div>
          </form>
          {added ? <p className="note" role="status">{added} has been added.</p> : null}
          {error ? <p className="error" role="alert">{error}</p> : null}
        </section>
        <section className="card">
          <div className="card-h"><span className="mark"><Icon name="users" /></span><h3>In the group</h3><span className="tag plain">{list.data?.length ?? 0}</span></div>
          <Loaded state={list}>{(rows) => rows.length ? (
            <table>
              <thead><tr><th>Name</th><th>Title</th><th>Division</th><th>Since</th><th /></tr></thead>
              <tbody>{rows.map((r) => (
                <tr key={r.userId}>
                  <td>{r.name}<div className="muted small">{r.email}</div></td><td>{r.title || '—'}</td><td>{r.division || '—'}</td>
                  <td>{new Date(r.addedAt).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                  <td className="num"><button className="btn ghost sm" disabled={pending} onClick={() => { if (window.confirm(`Remove ${r.name} from the Executive Group? They will no longer see the room.`)) void run(() => api.call('DELETE', `/executive/members/${r.userId}`), list.reload); }}>Remove</button></td>
                </tr>
              ))}</tbody>
            </table>
          ) : <p className="note">No one yet. Add the first executives on the left.</p>}</Loaded>
        </section>
      </div>
    </>
  );
}
