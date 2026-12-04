'use client';

import { Photo } from '@/components/media';
import { ClubHeader, ClubLock, useClubAccess } from '@/components/club-header';
import Link from 'next/link';
import { Suspense, useEffect, useState } from 'react';
import { useAction, useMarket, useResource } from '@quintara/app-core';
import { ROLES } from '@quintara/domain';
import type { MemberProfile, Role } from '@quintara/domain';
import { ActionError, Loading, ResourceView } from '@/components/states';
import { isEdited, useSection } from '@/components/section-copy';
import { initialsOf, kindOf, toneOf } from '@/components/people';
import { LIcon } from '@/components/qera-lodestar';
import { FilterChips, useQueryFilter } from '@/components/filter-chips';

const ROLE_LABEL: Record<Role, string> = { member: 'Members', founder: 'Founders', investor: 'Investors', creative: 'Creatives', executive: 'Executives' };

const ROLE_FILTERS = ROLES.filter((name): name is Exclude<Role, 'member'> => name !== 'member');

export default function MembersPage() {
  return <Suspense><Members /></Suspense>;
}

/** The Club: the directory (filtered by role on the server, ?role=investor), or the people QÉRA suggests (?view=meet). */
function Members() {
  const club = useSection('club');
  const { market } = useMarket();
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [role, setRole] = useQueryFilter('role', ROLE_FILTERS);
  const [view] = useQueryFilter('view', ['meet']);
  const [where, setWhere] = useQueryFilter('where', ['everywhere']);

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(search), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const members = useResource((api) => api.listMembers({ search: debounced, role: role || undefined }), [debounced, role]);
  // Everyone matching the search, for the counts beside each kind of member.
  const everyone = useResource((api) => api.listMembers({ search: debounced }), [debounced]);
  const city = market?.name;
  const here = (m: MemberProfile) => where === 'everywhere' || !city || m.city.toLowerCase() === city.toLowerCase();
  const pool = (everyone.data ?? []).filter(here);
  const access = useClubAccess();
  if (!access.ready) return <Loading />;
  if (!access.member) return <ClubLock active={view === 'meet' ? 'meet' : 'members'} />;

  return (
    <>
      <ClubHeader active={view === 'meet' ? 'meet' : 'members'}>{isEdited(club, 'club') ? <p className="lede">{club.description}</p> : null}</ClubHeader>
      {view === 'meet' ? <Suggestions onChanged={members.reload} /> : (
        <>
          <div className="club-filters">
            <FilterChips label="Type of member" value={role} onChange={setRole} options={[['', 'Everyone', pool.length], ...ROLE_FILTERS.map((name) => [name, ROLE_LABEL[name], pool.filter((m) => m.roles.includes(name)).length] as const)]} />
            {city ? <FilterChips label="Where" value={where} onChange={setWhere} options={[['', `In ${city}`], ['everywhere', 'All cities']]} /> : null}
          </div>
          <div className="club-search"><input type="search" aria-label="Search members" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, company, industry" /></div>
          <p className="secure club-secure"><LIcon name="shield" /><span>Contact details stay private until a member chooses to share them. Introductions are made only when both members agree.</span></p>
          <ResourceView resource={members} isEmpty={(list) => list.length === 0} empty={<p className="empty">No members match. Try fewer filters.</p>}>
            {(list) => {
              const shown = list.filter(here);
              return shown.length === 0 ? <p className="empty">No members match in {city}. <button type="button" className="link" onClick={() => setWhere('everywhere')}>Try all cities</button>.</p> : (
                <div className="pgrid club-grid">
                  {shown.map((member) => (
                    <Link className="pcard" key={member.id} href={`/members/${member.id}`}>
                      <span className={`portrait tone-${toneOf(member.id)}`} aria-hidden="true">
                        {member.avatarPath ? <Photo path={member.avatarPath} sizes="(max-width: 760px) 50vw, 300px" /> : initialsOf(member.fullName)}
                      </span>
                      {member.connection === 'connected' ? <span className="tag positive glass pcard-tag">Connected</span> : null}
                      <h3>{member.fullName}</h3>
                      <p>{[member.position, member.company].filter(Boolean).join(', ')}</p>
                      <p className="pcard-kind">{[kindOf(member), member.city].filter(Boolean).join(' · ')}</p>
                    </Link>
                  ))}
                </div>
              );
            }}
          </ResourceView>
        </>
      )}
      <Blocked onChanged={members.reload} />
    </>
  );
}

/** The members this person has blocked, with a way to undo it. Shown only when there are any. */
function Blocked({ onChanged }: { onChanged: () => void }) {
  const blocked = useResource((api) => api.listBlockedMembers(), []);
  const unblock = useAction(async (api, id: string) => { await api.unblockMember(id); return true; });
  if (!blocked.data?.length) return null;
  return (
    <section style={{ marginTop: '2rem' }}>
      <h3>Blocked</h3>
      {blocked.data.map((member) => (
        <article className="item-row plain" key={member.id}>
          <div><strong>{member.fullName}</strong><div className="muted">Cannot see your profile or contact you.</div></div>
          <div className="actions"><button className="btn quiet small" disabled={unblock.pending} onClick={async () => { if (await unblock.run(member.id)) { blocked.reload(); onChanged(); } }}>Unblock</button></div>
        </article>
      ))}
    </section>
  );
}

/** People to meet: a few members with the reasons, drawn only from what both profiles show. */
function Suggestions({ onChanged }: { onChanged: () => void }) {
  const suggestions = useResource((api) => api.listSuggestions(), []);
  const connect = useAction((api, id: string) => api.requestConnection(id));
  const matching = useSection('matching');
  return (
    <section id="people-to-meet" aria-label="People to meet">
      <Link className="qstrip" href="/qera?ask=Who%20should%20I%20meet%3F"><span className="orb" aria-hidden="true" /><p><b>QÉRA</b> · I chose these from your interests and what each member is looking for. Ask me why.</p><span className="go">Ask</span></Link>
      <p className="muted small" style={{ margin: '14px 0 0' }}>{matching.description}</p>
      <ResourceView resource={suggestions} isEmpty={(list) => list.length === 0} empty={<p className="empty">No suggestions yet. Add interests and what you are looking for to your profile.</p>}>
        {(list) => (
          <div className="meet-list">
            {list.map(({ member, reasons }) => (
              <article className="person-row" key={member.id} aria-label={member.fullName}>
                <Link href={`/members/${member.id}`} className={`face tone-${toneOf(member.id)}`} tabIndex={-1} aria-hidden="true">{member.avatarPath ? <Photo path={member.avatarPath} sizes="72px" /> : initialsOf(member.fullName)}</Link>
                <div>
                  <h3><Link href={`/members/${member.id}`}>{member.fullName}</Link></h3>
                  <small>{[member.position, member.company].filter(Boolean).join(', ')}{member.city ? `. ${member.city}.` : ''}</small>
                  {member.lookingFor ? <small className="accent">Looking for {member.lookingFor.charAt(0).toLowerCase() + member.lookingFor.slice(1)}</small> : null}
                  {reasons.map((reason) => <small key={reason}>{reason}.</small>)}
                </div>
                <div className="row"><Link className="btn quiet small" href={`/members/${member.id}`}>View profile</Link><button className="btn small" disabled={connect.pending} onClick={async () => { if (await connect.run(member.id)) { suggestions.reload(); onChanged(); } }}>Connect</button></div>
              </article>
            ))}
          </div>
        )}
      </ResourceView>
      <ActionError error={connect.error} />
    </section>
  );
}
