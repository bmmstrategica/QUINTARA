/**
 * Experience packages: several experiences brought together at one price, such as "Cape Town, the Luxury Week" for
 * visitors to the city. Staff edit what is inside and the price in the console; anyone may see a published package,
 * and a signed-in guest or member asks for dates, which the Lifestyle Curator confirms.
 */
import { z } from 'zod';

export const PACKAGE_AUDIENCES = ['tourists', 'members', 'everyone'] as const;
export type PackageAudience = (typeof PACKAGE_AUDIENCES)[number];
export const PACKAGE_AUDIENCE_LABEL: Record<PackageAudience, string> = { tourists: 'For visitors to the city', members: 'For members', everyone: 'For everyone' };
export const PACKAGE_PRICE_BASIS = ['person', 'couple', 'group'] as const;
export type PackagePriceBasis = (typeof PACKAGE_PRICE_BASIS)[number];
export const PACKAGE_PRICE_LABEL: Record<PackagePriceBasis, string> = { person: 'a person', couple: 'a couple', group: 'a group' };

export interface PackageItem {
  id: string;
  title: string;
  detail: string;
  /** "Full day", "30 minutes". */
  duration: string;
  /** A house photograph (see SCENES) shown for this part. */
  scene: string;
  /** When this part is one of Quintara's own experiences. */
  experienceId: string | null;
}
export interface ExperiencePackage {
  id: string;
  title: string;
  audience: PackageAudience;
  summary: string;
  description: string;
  priceMinor: number;
  currency: string;
  priceBasis: PackagePriceBasis;
  days: number;
  minGuests: number;
  maxGuests: number;
  items: PackageItem[];
  included: string[];
  scene: string;
  imageId: string | null;
  status: 'draft' | 'published' | 'archived';
  position: number;
  updatedAt: string;
}

export const packageItemSchema = z.object({
  id: z.string().trim().min(1).max(40).regex(/^[a-z0-9-]+$/, 'Use lower-case letters, numbers and dashes'),
  title: z.string().trim().min(2, 'Name this part').max(120),
  detail: z.string().trim().max(600).default(''),
  duration: z.string().trim().max(40).default(''),
  scene: z.string().trim().max(40).default('cape-town'),
  experienceId: z.uuid().nullable().default(null),
});
export const packageInputSchema = z.object({
  title: z.string().trim().min(3, 'Give the package a title').max(120),
  audience: z.enum(PACKAGE_AUDIENCES).default('tourists'),
  summary: z.string().trim().max(300).default(''),
  description: z.string().trim().max(4000).default(''),
  priceMinor: z.number().int().min(100, 'Set a price').max(100_000_000_00),
  priceBasis: z.enum(PACKAGE_PRICE_BASIS).default('person'),
  days: z.number().int().min(1).max(30).default(1),
  minGuests: z.number().int().min(1).max(50).default(1),
  maxGuests: z.number().int().min(1).max(50).default(8),
  items: z.array(packageItemSchema).min(1, 'Add at least one experience to the package').max(20),
  included: z.array(z.string().trim().min(2).max(120)).max(15).default([]),
  scene: z.string().trim().max(40).default('cape-town'),
  imageId: z.uuid().nullable().default(null),
  status: z.enum(['draft', 'published', 'archived']).default('draft'),
  position: z.number().int().min(0).max(999).default(0),
}).refine((p) => p.minGuests <= p.maxGuests, { message: 'The smallest party cannot be larger than the largest', path: ['minGuests'] })
  .refine((p) => new Set(p.items.map((i) => i.id)).size === p.items.length, { message: 'Each part needs its own id', path: ['items'] });
export type PackageInput = z.input<typeof packageInputSchema>;

export const packageRequestSchema = z.object({
  startDate: z.iso.date('Choose a start date'),
  guests: z.number().int().min(1).max(50),
  notes: z.string().trim().max(1000).default(''),
});
export interface PackageRequest {
  id: string;
  packageId: string;
  packageTitle: string;
  startDate: string;
  guests: number;
  notes: string;
  quotedMinor: number;
  currency: string;
  status: 'requested' | 'confirmed' | 'declined' | 'cancelled';
  staffNote: string;
  createdAt: string;
  /** For staff: who asked. */
  name?: string;
  email?: string;
  kind?: 'member' | 'guest';
}

/** What a party pays: per person times guests, or the couple/group price as it stands. */
export function packageQuote(p: Pick<ExperiencePackage, 'priceMinor' | 'priceBasis'>, guests: number): number {
  if (p.priceBasis === 'person') return p.priceMinor * guests;
  if (p.priceBasis === 'couple') return p.priceMinor * Math.ceil(guests / 2);
  return p.priceMinor;
}
