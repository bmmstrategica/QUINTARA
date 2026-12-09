'use client';

/** Which QÉRA capabilities are on for the person signed in (set in the Admin Console). */
import { useResource, useSession } from '@quintara/app-core';

export interface QeraFeatures { features: Record<string, boolean>; plan: string; planName: string; limits: { asksPerDay: number; memoryItems: number; connectedAccounts: number; voice: boolean; emailDays: number }; member: boolean }

const CORE = ['daily', 'agenda', 'communications', 'delegate', 'memory', 'concierge', 'voice', 'lifestyle', 'find_my_people', 'city_intel'];

/** What is on for this person. Until it loads, the launch core is assumed on and everything paused off. */
export function useQeraFeatures() {
  const { session, guest } = useSession();
  const signedIn = Boolean(session || guest);
  const r = useResource((api) => (signedIn ? api.qera<QeraFeatures>('GET', '/features') : Promise.resolve(null)), [signedIn]);
  const on = (key: string) => (r.data ? Boolean(r.data.features[key]) : CORE.includes(key));
  return { data: r.data ?? null, on, reload: r.reload };
}
