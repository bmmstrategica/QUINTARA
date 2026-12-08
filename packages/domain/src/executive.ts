/**
 * The Executive Group Chat: a private room under The Club for the executives the Super Administrator adds in the
 * console. Nobody else sees it, or that it exists. Members talk about the work, share photographs, and keep the key
 * performance indicators of each division of the company, which they update in the room.
 */
import { z } from 'zod';

export interface ExecMember { userId: string; name: string; initials: string; title: string; division: string; addedAt: string }
export interface ExecMessage {
  id: string;
  kind: 'message' | 'kpi' | 'system';
  author: { userId: string; name: string; initials: string; title: string } | null;
  body: string;
  /** A photograph, read with the signed-in session (it is never public). */
  imagePath: string | null;
  division: string;
  createdAt: string;
  mine: boolean;
}
export type KpiStatus = 'on_track' | 'at_risk' | 'off_track' | 'no_data';
export const KPI_STATUS_LABEL: Record<KpiStatus, string> = { on_track: 'On track', at_risk: 'At risk', off_track: 'Off track', no_data: 'No figure yet' };
export interface ExecKpi {
  id: string; division: string; name: string; period: string;
  target: number; actual: number | null; unit: string; direction: 'higher' | 'lower';
  ownerId: string | null; ownerName: string; note: string;
  /** How far the actual is towards the target, 0 to 100+ (null without a figure). */
  progress: number | null;
  status: KpiStatus;
  updatedAt: string; updatedBy: string;
}
export interface ExecRoom { me: ExecMember; members: ExecMember[]; messages: ExecMessage[]; kpis: ExecKpi[]; divisions: string[] }

export const execMessageSchema = z.object({
  body: z.string().trim().max(4000).default(''),
  imageId: z.uuid().nullable().default(null),
  division: z.string().trim().max(80).default(''),
}).refine((m) => m.body.length > 0 || m.imageId, { message: 'Write a message or add a photograph', path: ['body'] });

const PERIOD = /^[0-9]{4}(-Q[1-4]|-[0-9]{2}|-H[12]|-FY)$/;
export const execKpiSchema = z.object({
  division: z.string().trim().min(2, 'Choose a division').max(80),
  name: z.string().trim().min(2, 'Name the KPI').max(120),
  period: z.string().trim().regex(PERIOD, 'Use a period such as 2027-Q1, 2027-03, 2027-H1 or 2027-FY'),
  target: z.number().finite(),
  actual: z.number().finite().nullable().default(null),
  unit: z.string().trim().max(20).default(''),
  direction: z.enum(['higher', 'lower']).default('higher'),
  ownerId: z.uuid().nullable().default(null),
  note: z.string().trim().max(500).default(''),
});
export const execKpiUpdateSchema = z.object({
  target: z.number().finite().optional(),
  actual: z.number().finite().nullable().optional(),
  note: z.string().trim().max(500).optional(),
  name: z.string().trim().min(2).max(120).optional(),
  ownerId: z.uuid().nullable().optional(),
});
export const execMemberSchema = z.object({
  email: z.email('Enter the email address of their Quintara account').max(200),
  title: z.string().trim().max(80).default(''),
  division: z.string().trim().max(80).default(''),
});

/** On track at 95% of the target or better, at risk from 75%, off track below. */
export function kpiStatus(k: { target: number; actual: number | null; direction: 'higher' | 'lower' }): { progress: number | null; status: KpiStatus } {
  if (k.actual === null) return { progress: null, status: 'no_data' };
  const ratio = k.direction === 'higher' ? (k.target === 0 ? 1 : k.actual / k.target) : (k.actual === 0 ? 1 : k.target / k.actual);
  const progress = Math.max(0, Math.round(ratio * 100));
  return { progress, status: ratio >= 0.95 ? 'on_track' : ratio >= 0.75 ? 'at_risk' : 'off_track' };
}
