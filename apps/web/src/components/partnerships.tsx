'use client';

/** Shared pieces of the Quintara Partnership Network: shapes, the stage tracker, documents and money. */
import { PN_DEFAULT_CATEGORIES, PN_STAGES, PN_STAGE_FOR_PARTNER } from '@quintara/domain';
import type { PnCategory, PnStage } from '@quintara/domain';

export type Org = {
  id: string; name: string; description: string; industry: string; registrationNo: string; vatNo: string; country: string; city: string; markets: string[]; website: string;
  socials: Record<string, string>; repName: string; repTitle: string; repEmail: string; repPhone: string; status: 'registered' | 'approved' | 'suspended' | 'closed'; partnerId: string | null;
};
export type Application = {
  id: string; number: string; title: string; categories: string[]; reasons: string; proposal: string; valueForMembers: string; expectations: string; commercialStructure: string;
  budgetMinor: number | null; startOn: string | null; outcomes: string; stage: PnStage; stageLabel: string; infoRequested: string | null; submittedAt: string | null; stageChangedAt: string; decision: string | null;
};
export type PnDoc = { id: string; applicationId: string | null; kind: string; title: string; fileName: string; mime: string; sizeBytes: number; at: string };
export type Portal = {
  organisation: Org | null; categories: PnCategory[]; applications: Application[]; approved: boolean;
  messages: { id: string; applicationId: string | null; fromPartner: boolean; kind: string; body: string; author: string; at: string }[];
  documents: PnDoc[];
  meetings: { id: string; applicationId: string | null; title: string; startsAt: string; minutes: number; location: string; status: string }[];
  notifications: { id: string; title: string; at: string; read: boolean }[];
  partnership: null | {
    partnerId: string | null;
    agreements: { id: string; title: string; startsOn: string | null; endsOn: string | null; status: string; contractedValueMinor: number; autoRenew: boolean }[];
    terms: { kind: string; label: string; ratePct: number | null; amountMinor: number | null; frequency: string; settlement: string }[];
    transactions: { id: string; status: string; kind: string; description: string; amountMinor: number; onDate: string; direction: 'in' | 'out'; reference: string }[];
    campaigns: { id: string; title: string; status: string; at: string }[];
    performance: { bookings: number; confirmedBookings: number; activeOffers: number; redemptions: number; campaigns: number };
    totals: { invoicedMinor: number; paidToQuintaraMinor: number; settledToYouMinor: number };
  };
};

/** The categories, from the service; in preview, the defaults. */
export const fallbackCategories = (): PnCategory[] => PN_DEFAULT_CATEGORIES.map((c, i) => ({ ...c, active: true, position: i + 1 }));

export const rands = (minor: number | null | undefined) => (minor === null || minor === undefined ? '—' : `R ${(minor / 100).toLocaleString('en-ZA', { maximumFractionDigits: 0 })}`);
export const when = (iso: string) => new Date(iso).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
export const whenTime = (iso: string) => new Date(iso).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' });

/** The steps an applicant sees, from submission to an active partnership (Quintara's internal steps are folded together). */
const TRACK: { label: string; stages: PnStage[] }[] = [
  { label: 'Submitted', stages: ['submitted'] },
  { label: 'Review', stages: ['under_review', 'due_diligence'] },
  { label: 'Discussion', stages: ['discovery_meeting', 'negotiation'] },
  { label: 'Decision', stages: ['management_approval'] },
  { label: 'Agreement', stages: ['contracting'] },
  { label: 'Active', stages: ['active', 'renewal'] },
];
export function StageTrack({ stage }: { stage: PnStage }) {
  if (stage === 'draft' || stage === 'rejected' || stage === 'withdrawn' || stage === 'closed') return <p className="pn-stage-note">{PN_STAGE_FOR_PARTNER[stage]}</p>;
  const at = TRACK.findIndex((t) => t.stages.includes(stage));
  return (
    <ol className="pn-track" aria-label={`Progress: ${PN_STAGE_FOR_PARTNER[stage]}`}>
      {TRACK.map((t, i) => <li key={t.label} className={i < at ? 'done' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}><span />{t.label}</li>)}
    </ol>
  );
}
export const OPEN_STAGES = PN_STAGES.filter((s) => !['draft', 'active', 'renewal', 'closed'].includes(s));

export async function fileToBase64(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(bin);
}
export const ACCEPT = '.pdf,.png,.jpg,.jpeg,.webp,.svg,.docx,.pptx,.xlsx';
export const mimeOf = (f: File) => f.type || ({ pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' } as Record<string, string>)[f.name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream';

/** Opens a document from the Partner Portal (signed-in, with the session cookie). */
export async function openDocument(id: string, name: string) {
  const base = process.env.NEXT_PUBLIC_API_URL ?? '';
  const r = await fetch(`${base}/v1/partnerships/documents/${id}`, { credentials: 'include' });
  if (!r.ok) throw new Error('The document could not be opened.');
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
