import type { MemberProfile, Role } from '@quintara/domain';

/** Two initials for a portrait placeholder until the member adds a photograph. */
export const initialsOf = (name: string) => name.split(/\s+/).filter(Boolean).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

/** A stable colour (one of six) for a member's placeholder portrait, spread evenly across members. */
export function toneOf(id: string): number {
  let h = 2166136261;
  for (const ch of id) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h % 6;
}

const KIND: Record<Exclude<Role, 'member'>, string> = { founder: 'Founder', investor: 'Investor', creative: 'Creative', executive: 'Executive' };

/** What kind of member someone is (Founder, Investor…), from their roles; otherwise their industry. */
export function kindOf(m: Pick<MemberProfile, 'roles' | 'industry'>): string {
  const role = m.roles.find((r): r is Exclude<Role, 'member'> => r !== 'member');
  return role ? KIND[role] : m.industry;
}
