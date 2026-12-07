/** The staff side of the API, used by the admin app. */
import type { TvEpisode, TvEpisodeInput, TvSeries, TvSeriesInput,
  AdvanceOrderInput, DeliveryOption, DeliveryOptionInput, DispatchInput, Order, OrderEvent, Product, ProductInput,
  PartnerBooking, HomeSlide, PhotoArea, PhotoSubjectArea, SitePhoto, LifestyleService, LifestyleServiceInput, ServicePackage, ServicePackageInput, ServiceRequest, ServiceRequestStatus,
  BusinessListing, BusinessPerson, BusinessRole, BusinessUpdate, BusinessUpdateInput, ListingEdit, RmEnquiry, Introduction,
  Admission, ApplicationData, ApplicationStatus, ConciergeRequest, ConciergeStatus, Experience, Partner, PartnerInput, Privilege, PrivilegeInput, PublishStatus, ReportReason, StaffRole, Market, MarketInput, StaffUpcomingCity, UpcomingCityInput, StaffAnnouncement, AnnouncementInput, StaffHomeCollection, HomeCollectionInput, SectionCopy, SectionCopyInput, SectionKey, Residency, ApplicationQuestions, BuiltinQuestionKey, BuiltinQuestionInput, CustomQuestionInput, TwoFactorStatus, TwoFactorSetup } from '@quintara/domain';
import type { QeraConversationSummary, QeraConversationView, QeraDashboard, QeraEscalation, QeraKnowledgeEntry, QeraKnowledgeInput, QeraModelCall, QeraPromptVersion, QeraSettingsInput, QeraSettingsView } from '@quintara/domain';
import { createRequester, queryString } from './http.ts';
import type { HttpApiOptions } from './http.ts';

/** An order as staff see it, with who bought it and every step, including internal notes. */
export interface StaffOrder extends Order {
  buyer: 'member' | 'guest';
  contactEmail: string | null;
  updatedAt: string;
  /** For an unpaid order: when it lapses. */
  payBy: string | null;
  history: (OrderEvent & { by: string })[];
}
export interface UploadedPhoto { id: string; path: string; width: number; height: number; bytes: number }
/** A photograph in the Photography section, with where it is used. `subjectName` is the experience, partner or service. */
export interface StaffPhotograph extends SitePhoto {
  area: PhotoArea; subjectId: string | null; subjectName: string | null; position: number; isActive: boolean;
  /** House photographs: the scene of the house photography this photograph replaces. */
  scene: string | null;
  width: number | null; height: number | null; createdAt: string;
}
export interface PhotographInput { area: PhotoArea; subjectId?: string | null; /** House photographs only. */ scene?: string; imageId: string; altText?: string; caption?: string; credit?: string; position?: number; isActive?: boolean; /** The point kept in view, percent across and down (50/50 is the centre). */ focusX?: number; focusY?: number }
/** What photographs can be attached to, per area the member of staff manages (an area they do not manage is left out). */
export type PhotoSubjects = Partial<Record<PhotoSubjectArea, { id: string; name: string; detail: string }[]>>;
export type PhotographChanges = Partial<Omit<PhotographInput, 'subjectId'>> & { subjectId?: string | null };
/** How a photograph is stored: its longest side in pixels, the quality (70 to 100), and the part to keep, as fractions. */
export interface PhotoUploadOptions { maxEdge?: number; quality?: number; crop?: { x: number; y: number; width: number; height: number } | null }
export interface StaffAccount {
  userId: string; fullName: string; email: string; title: string; role: StaffRole; status: 'active' | 'suspended';
  /** Two-factor set up. */
  twoFactor: boolean; lastSignInAt: string | null; lastActiveAt: string | null; createdAt: string;
  /** The signed-in member of staff. */
  you: boolean;
}
/** One entry: an action (what was done to which record) or a request (what was opened or sent). */
export interface AuditEntry {
  kind: 'action' | 'request'; seq: number; at: string; staffId: string | null; staffName: string; action: string; summary: string;
  entityType: string | null; entityId: string | null; details: unknown; status: number | null; ip: string | null; device: string | null;
}
export interface AuditFilters { staff?: string; kind?: 'action' | 'request' | 'all'; q?: string; from?: string; to?: string; limit?: number }
export interface AuditCheck { entries: number; intact: boolean; firstBrokenAt: number | null }
const auditQuery = (f: AuditFilters) => ({ staff: f.staff, kind: f.kind, q: f.q, from: f.from, to: f.to, limit: f.limit?.toString() });
const insightQuery = (q: InsightQuery) => ({ period: q.period, from: q.from, to: q.to });
export interface StaffSession { userId: string; roles: StaffRole[] }
/** A city, with how much has been prepared in it. */
export interface StaffMarket extends Market { experiences: number; members: number; partners: number; services: number; products: number }
export interface StaffApplication { id: string; status: ApplicationStatus; data: ApplicationData; email: string | null; submittedAt: string | null; offeredTierName: string | null; decisionNote: string | null; offer: { tierId: string; priceMinor: number; discountMinor: number; discountReason: string | null; currency: string } | null; requestedTier: { id: string; name: string; priceMinor: number; currency: string; termMonths: number | null } | null }
export interface StaffTier { id: string; marketId: string; name: string; priceMinor: number; currency: string; billingPeriod: string; residency: Residency | null; termMonths: number | null; /** Quintara Charter Members: assigned only by staff on approval, no fee. */ isCharter: boolean }
export interface StaffMember { id: string; userId: string; memberNumber: string; status: string; fullName: string; email: string; tierName: string; roles: string[]; joinedAt: string }
/** Staff always see the date and the seat counts. */
export interface StaffExperience extends Omit<Experience, 'startsAt' | 'capacity' | 'seatsTaken' | 'priceMinor' | 'memberPriceMinor'> { priceMinor: number; memberPriceMinor: number; startsAt: string; capacity: number; seatsTaken: number; status: 'draft' | 'published' | 'cancelled' | 'completed'; isHidden: boolean; seatsHeld: number; paymentHoldMinutes: number; refundHours: number }
export type BillingPeriod = 'month' | 'year' | 'once' | 'none';
export interface StaffTierDetail extends StaffTier { isActive: boolean; members: number; description: string; benefits: string[] }
export interface TierInput { name: string; priceMinor: number; currency: string; billingPeriod: BillingPeriod; isActive?: boolean; residency?: Residency | null; termMonths?: number | null; description?: string; benefits?: string[] }
export interface StaffPaymentsPage { payments: StaffPayment[]; count: number; nextOffset: number | null; totals: { currency: string; receivedMinor: number; refundedMinor: number }[] }
export interface StaffPayment { id: string; purpose: string; payer: string; description: string; amountMinor: number; refundedMinor: number; currency: string; status: 'pending' | 'paid' | 'failed' | 'refunded'; provider: string; failureReason: string | null; createdAt: string }
export interface Guest { bookingId: string; memberId: string; memberNumber: string; fullName: string; seats: number; status: string; ticketCode: string; checkedInAt: string | null }
export interface StaffConciergeRequest extends ConciergeRequest { memberName: string; memberNumber: string }
export interface StaffReport { id: string; reason: ReportReason; detail: string; status: 'open' | 'dismissed' | 'suspended'; createdAt: string; reporter: { id: string; fullName: string }; reported: { id: string; fullName: string; status: string } }
/** Counts and totals only: nothing here identifies a member. */
export type InsightPeriod = '7d' | '30d' | '90d' | '12m' | 'ytd';
export interface InsightQuery { period?: InsightPeriod; from?: string; to?: string }
export interface InsightRange { from: string; to: string; label: string }
/** The Overview: GET /admin/v1/dashboard. A section is null when the viewer's role does not include it. */
export interface StaffDashboard {
  market: { name: string; currency: string };
  me: { fullName: string; title: string };
  business: null | {
    revenueMinor: number; revenuePrevMinor: number; activeMembers: number; newMembers: number; newMembersPrev: number;
    bookings: number; bookingsPrev: number; orders: number; ordersPrev: number; revenueBySource: { label: string; totalMinor: number }[];
    revenueByMonth: { label: string; totalMinor: number }[];
  };
  membership: null | { activeMembers: number; suspendedMembers: number; applicationsToReview: number; awaitingPayment: number; renewalsDue30: number };
  experiences: null | {
    upcoming: number; full: number; seatsBooked: number; seatsTotal: number; awaitingDecision: number;
    next: { id: string; title: string; startsAt: string; seatsTaken: number; capacity: number; area: string; cover: string | null }[];
  };
  concierge: null | { openRequests: number; newRequests: number; openServiceRequests: number; partnerBookingsWaiting: number };
  maison: null | { toProcess: number; preparing: number; withCourier: number };
  businessHub: null | {
    toReview: number; live: number; publishedThisWeek: number; submitted30: number;
    introductionsWaiting: number; introductionsMade30: number; enquiriesOpen: number; updatesPublished30: number;
    latest: { id: string; title: string; kind: string; status: string; createdAt: string }[];
  };
  community: null | { guests: number; newGuests30: number; connectionsMade30: number; reportsOpen: number; cityInterest: number };
  qera: null | { activePeople7: number; messages7: number; whatsappShare7: number; escalationsOpen: number; actionsConfirmed30: number; notHelpful30: number };
  lifestyle: null | { partnersLive: number; redemptions30: number; partnerBookings30: number; servicesLive: number };
  finance: null | { failed30: number; pending: number; refunded30: number };
  content: null | { announcementsLive: number; episodesLive: number; comingSoon: number; tvViewers30: number };
  /** The last seven days across the house, newest first. No member is named. */
  activity: { kind: 'business' | 'application' | 'booking' | 'order' | 'request' | 'report' | 'guest' | 'partner'; text: string; at: string; href: string }[];
  attention: { kind: 'application' | 'request' | 'booking' | 'business' | 'report' | 'payment'; title: string; detail: string; href: string }[];
  generatedAt: string;
}

export interface StaffInsights {
  market: { name: string; currency: string };
  period: InsightRange;
  previous: InsightRange;
  bucket: 'day' | 'week' | 'month';
  headline: {
    revenueMinor: number; revenuePrevMinor: number; activeMembers: number; newMembers: number; newMembersPrev: number; lapsedMembers: number;
    renewalRate: number | null; autoRenewShare: number | null; bookings: number; bookingsPrev: number; orders: number; ordersPrev: number;
  };
  revenueSeries: { bucket: string; label: string; bySource: Record<string, number> }[];
  revenueBySource: { source: string; label: string; totalMinor: number; count: number; refundedMinor: number }[];
  membership: {
    byTier: { tier: string; count: number }[];
    flow: { bucket: string; label: string; joined: number; lapsed: number }[];
    renewals: { due30: number; due60: number; autoRenewOn: number; autoRenewOff: number; failing: number; renewed: number; lapsed: number };
    applications: { submitted: number; approved: number; activated: number; declined: number; waitlisted: number };
  };
  experiences: { id: string; title: string; startsAt: string; capacity: number; seatsTaken: number; bookings: number; revenueMinor: number }[];
  services: { name: string; requests: number }[];
  partners: { name: string; bookings: number; redemptions: number }[];
  maison: { orders: number; revenueMinor: number; averageMinor: number; cancelled: number; topProducts: { title: string; units: number; revenueMinor: number }[] };
  concierge: { kind: string; count: number }[];
  club: { connections: number; conversations: number; blocks: number; openReports: number };
  engagement: { qeraMessages: number; qeraActionsConfirmed: number; membersWithPush: number; pushShare: number | null };
}
/** A membership coming up for renewal, failing to renew, or lapsed. Card details are never shown to staff. */
export interface StaffRenewal {
  memberId: string; memberName: string; memberNumber: string; tierName: string; termEndsAt: string | null; autoRenew: boolean; cardOnFile: boolean;
  cardExpiresBeforeRenewal: boolean; attempts: number; nextAttemptAt: string | null; lastFailure: string | null; status: string; lapsedAt: string | null; amountMinor: number; currency: string;
}
export interface StaffClosure { userId: string; fullName: string; memberNumber: string; requestedAt: string; eraseAfter: string; erasedAt: string | null }
export interface StaffPrivilege extends Privilege { status: PublishStatus; totalUses: number }
export interface StaffPartner extends Omit<Partner, 'privileges'> { status: PublishStatus; privileges: StaffPrivilege[] }
export interface StaffPartnerBooking extends PartnerBooking { memberName: string; emailed: boolean }
export interface StaffServicePackage extends ServicePackage { status: PublishStatus; position: number }
export interface StaffService extends Omit<LifestyleService, 'packages'> { status: PublishStatus; position: number; requests: number; packages: StaffServicePackage[] }
export interface StaffServiceRequest extends ServiceRequest { contactName: string; contactEmail: string; isMember: boolean }
export interface StaffHomeSlide extends HomeSlide { isActive: boolean; position: number }
export interface StaffBusinessUpdate extends BusinessUpdate { status: PublishStatus; enquiries: number }
export interface StaffRmEnquiry extends RmEnquiry { memberName: string; memberNumber: string; memberRole: string }
export interface StaffIntroduction { id: string; status: Introduction['status']; note: string; listingTitle: string | null; requester: BusinessPerson; target: BusinessPerson; createdAt: string }
export interface StaffProduct extends Product { status: PublishStatus; memberPriceMinor: number | null }
export interface StaffDeliveryOption extends DeliveryOption { isActive: boolean }
export interface StaffTvEpisode extends TvEpisode { status: PublishStatus; viewers: number }
export interface StaffTvSeries extends Omit<TvSeries, 'episodes'> { status: PublishStatus; episodes: StaffTvEpisode[] }
export interface ExperienceInput {
  title: string; category: string; summary?: string; description?: string; startsAt: string; timezone: string; venueName?: string; area?: string;
  dressCode?: string; host?: string; capacity: number; seatsHeld?: number; priceMinor?: number; memberPriceMinor?: number; currency: string;
  admission: Admission; isHidden?: boolean; openToGuests?: boolean; guestPolicy?: string; maxSeatsPerBooking?: number; paymentHoldMinutes?: number; refundHours?: number; status?: 'draft' | 'published' | 'cancelled';
}

export interface AdminApi {
  getSession(): Promise<StaffSession | null>;
  /* The QÉRA Control Centre. */
  getQeraDashboard(days?: number): Promise<QeraDashboard>;
  getQeraSettings(): Promise<QeraSettingsView>;
  updateQeraSettings(input: QeraSettingsInput): Promise<QeraSettingsView>;
  listQeraPrompts(): Promise<QeraPromptVersion[]>;
  createQeraPrompt(input: { body: string; note?: string }): Promise<QeraPromptVersion>;
  /** `null` goes back to the built-in prompt. */
  publishQeraPrompt(id: string | null): Promise<void>;
  listQeraKnowledge(): Promise<QeraKnowledgeEntry[]>;
  createQeraKnowledge(input: QeraKnowledgeInput): Promise<QeraKnowledgeEntry>;
  updateQeraKnowledge(id: string, input: QeraKnowledgeInput): Promise<QeraKnowledgeEntry>;
  deleteQeraKnowledge(id: string): Promise<void>;
  listQeraModelCalls(failedOnly?: boolean): Promise<QeraModelCall[]>;
  listQeraEscalations(): Promise<QeraEscalation[]>;
  listQeraConversations(): Promise<QeraConversationSummary[]>;
  /** Recorded in the audit log with the reason. */
  readQeraConversation(userId: string, reason: string): Promise<QeraConversationView>;
  /** Every city, open or not, with counts. */
  listMarkets(): Promise<StaffMarket[]>;
  /** Adds a city, closed. */
  createMarket(input: MarketInput): Promise<Market>;
  setMarketOpen(id: string, isOpen: boolean): Promise<Market>;
  /** Cities announced as opening next, with how many people asked to hear when each opens. */
  listAnnouncements(): Promise<StaffAnnouncement[]>;
  createAnnouncement(input: AnnouncementInput): Promise<StaffAnnouncement>;
  updateAnnouncement(id: string, changes: Partial<AnnouncementInput>): Promise<StaffAnnouncement>;
  deleteAnnouncement(id: string): Promise<void>;
  listUpcomingCities(): Promise<StaffUpcomingCity[]>;
  createUpcomingCity(input: UpcomingCityInput): Promise<StaffUpcomingCity>;
  updateUpcomingCity(id: string, changes: Partial<UpcomingCityInput>): Promise<StaffUpcomingCity>;
  deleteUpcomingCity(id: string): Promise<void>;
  listSectionCopy(): Promise<SectionCopy[]>;
  updateSectionCopy(key: SectionKey, input: SectionCopyInput): Promise<SectionCopy>;
  /** Back to Quintara's default wording. */
  resetSectionCopy(key: SectionKey): Promise<SectionCopy>;
  /** The city staff are working in: lists show it and new entries are created in it. */
  setMarket(slug: string | null): void;
  /** With a code in production (`getAuthConfig`), or by address alone in development. */
  /** With `twoFactor` set, the sign-in waits for its second step (verifyTwoFactor, or setting up an authenticator). */
  signIn(email: string, code?: string): Promise<{ userId: string | null; roles: StaffRole[]; twoFactor?: 'verify' | 'enrol' }>;
  getAuthConfig(): Promise<{ method: 'dev' | 'code' }>;
  requestSignInCode(email: string): Promise<void>;
  signOut(): Promise<void>;
  /** Two-factor for the signed-in member of staff. */
  getTwoFactor(): Promise<TwoFactorStatus>;
  startTwoFactorSetup(code?: string): Promise<TwoFactorSetup>;
  confirmTwoFactor(code: string): Promise<{ recoveryCodes: string[] }>;
  verifyTwoFactor(code: string): Promise<StaffSession>;
  newRecoveryCodes(code: string): Promise<{ recoveryCodes: string[] }>;
  /** Admin console accounts (up to five active) and how many seats are used. Administrators only. */
  listStaff(): Promise<{ staff: StaffAccount[]; seats: { used: number; total: number } }>;
  /** Adds an account; the person is emailed how to sign in. */
  addStaff(input: { fullName: string; email: string; title?: string; role: StaffRole }): Promise<{ userId: string }>;
  updateStaff(userId: string, input: { fullName?: string; title?: string; role?: StaffRole; status?: 'active' | 'suspended' }): Promise<void>;
  /** The audit log, newest first. Administrators see everyone; others see their own. */
  listAudit(filters?: AuditFilters): Promise<{ entries: AuditEntry[]; all: boolean; staff: { userId: string; fullName: string }[] }>;
  /** The address of the CSV export for these filters (opened in the browser, with the staff cookie). */
  auditExportUrl(filters?: AuditFilters): string;
  /** Recomputes the hash chains: any entry removed or altered shows where the chain breaks. */
  verifyAudit(): Promise<{ actions: AuditCheck; requests: AuditCheck; checkedAt: string }>;
  /** Clears someone's authenticator after they lost their phone and codes, once identified. Signs them out everywhere. Administrators only. */
  resetTwoFactor(userId: string, reason: string): Promise<void>;
  listApplications(status?: ApplicationStatus): Promise<StaffApplication[]>;
  reviewApplication(id: string, status: 'under_review' | 'interview' | 'waitlisted' | 'declined', note?: string): Promise<void>;
  /** Approves with a tier; a discount on the fee (an amount in minor units, or a percentage) needs the finance permission. */
  /** `charterMonths`: Quintara Charter Members only, the months of free membership (defaults to the term applied for). */
  approveApplication(id: string, tierId: string, discount?: { kind: 'amount' | 'percent'; value: number; reason: string }, charterMonths?: number): Promise<void>;
  listTiers(): Promise<StaffTier[]>;
  listApplicationQuestions(): Promise<ApplicationQuestions>;
  updateBuiltinQuestion(key: BuiltinQuestionKey, input: BuiltinQuestionInput): Promise<ApplicationQuestions>;
  resetBuiltinQuestion(key: BuiltinQuestionKey): Promise<ApplicationQuestions>;
  createApplicationQuestion(input: CustomQuestionInput): Promise<ApplicationQuestions>;
  updateApplicationQuestion(id: string, changes: Partial<CustomQuestionInput>): Promise<ApplicationQuestions>;
  listAllTiers(): Promise<StaffTierDetail[]>;
  createTier(input: TierInput): Promise<void>;
  updateTier(id: string, changes: Partial<Omit<TierInput, 'currency'>>): Promise<void>;
  /** The ledger a page at a time (newest first), with totals over every payment. */
  listPayments(query?: { status?: StaffPayment['status']; offset?: number; limit?: number }): Promise<StaffPaymentsPage>;
  /** Addresses that download the whole ledger, and the members of the city being worked in, as CSV. */
  paymentsExportUrl(): string;
  /** The Finance Centre (/admin/v1/finance/...): a call, and the address of a download. */
  finance<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>;
  financeUrl(path: string): string;
  /** Admin & HR, Legal Affairs and the data room (paths under /admin/v1): a call, and the address of a download. */
  call<T = unknown>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T>;
  url(path: string): string;
  membersExportUrl(): string;
  listMembers(): Promise<StaffMember[]>;
  setMemberStatus(id: string, status: 'active' | 'suspended'): Promise<void>;
  setMemberRole(id: string, role: BusinessRole, granted: boolean): Promise<void>;
  listExperiences(): Promise<StaffExperience[]>;
  createExperience(input: ExperienceInput): Promise<StaffExperience>;
  updateExperience(id: string, changes: Partial<ExperienceInput>): Promise<StaffExperience>;
  inviteMember(experienceId: string, memberId: string): Promise<void>;
  listGuests(experienceId: string): Promise<Guest[]>;
  decideBooking(bookingId: string, decision: 'confirm' | 'decline'): Promise<void>;
  /** Cancels a member's booking with a reason; a refund (full, part, none) needs the finance permission. */
  cancelBooking(bookingId: string, input: { reason: string; refund: 'full' | 'partial' | 'none'; amountMinor?: number }): Promise<{ bookingId: string; status: 'cancelled'; refundedMinor: number; refundFailed: boolean }>;
  /** Refunds a received payment, in full or `amountMinor` of what is left (finance only). Cancels nothing. */
  refundPayment(paymentId: string, input: { reason: string; amountMinor?: number }): Promise<{ paymentId: string; refundedMinor: number; status: 'paid' | 'refunded' }>;
  /** Cancels a whole experience: every booking cancelled and every payment refunded in full, each guest told why. */
  cancelExperience(experienceId: string, reason: string): Promise<{ experienceId: string; bookingsCancelled: number; refunds: number; refundedMinor: number; currency: string; refundsFailed: number }>;
  checkIn(ticketCode: string): Promise<{ fullName: string; seats: number; experienceTitle: string }>;
  listBusinessListings(): Promise<BusinessListing[]>;
  reviewListing(id: string, decision: 'publish' | 'decline' | 'close', note?: string): Promise<void>;
  /** Corrects a member's listing. The kind cannot be changed. */
  editListing(id: string, changes: Omit<ListingEdit, 'kind'>): Promise<void>;
  listBusinessUpdates(): Promise<StaffBusinessUpdate[]>;
  createBusinessUpdate(input: BusinessUpdateInput): Promise<{ id: string }>;
  updateBusinessUpdate(id: string, changes: Partial<BusinessUpdateInput>): Promise<void>;
  deleteBusinessUpdate(id: string): Promise<void>;
  listRmEnquiries(): Promise<StaffRmEnquiry[]>;
  replyToRmEnquiry(id: string, body: string): Promise<void>;
  closeRmEnquiry(id: string): Promise<void>;
  listIntroductions(): Promise<StaffIntroduction[]>;
  /** `offer` puts the request to the other member; `not_progressed` lets it rest. */
  handleIntroduction(id: string, decision: 'offer' | 'not_progressed'): Promise<void>;
  listProducts(): Promise<StaffProduct[]>;
  createProduct(input: ProductInput): Promise<{ id: string }>;
  updateProduct(id: string, changes: Partial<Omit<ProductInput, 'currency'>>): Promise<void>;
  /** Every order from placement: paid ones first, then unpaid and closed ones, with the full history. */
  listOrders(): Promise<StaffOrder[]>;
  /** Moves a paid order on by one step: preparing, dispatched, delivered. Dispatching needs the courier details. */
  /** One step on: processing, dispatched (courier and tracking number), received (who took it in). The note is shown to the buyer. */
  advanceOrder(id: string, input?: AdvanceOrderInput | DispatchInput): Promise<void>;
  /** A note for staff only. */
  addOrderNote(id: string, note: string): Promise<void>;
  /** Cancels an order before dispatch and refunds a paid one. The buyer is told the reason. */
  cancelOrder(id: string, reason: string): Promise<void>;
  listDeliveryOptions(): Promise<StaffDeliveryOption[]>;
  createDeliveryOption(input: DeliveryOptionInput): Promise<{ id: string }>;
  updateDeliveryOption(id: string, changes: Partial<Omit<DeliveryOptionInput, 'currency'>>): Promise<void>;
  /** Uploads a JPEG, PNG or WebP of up to 2 MB and returns its id for a product. */
  uploadImage(contentType: string, dataBase64: string): Promise<UploadedPhoto>;
  /** Uploads a photograph as it is (up to 40 MB), stored at the size, crop and quality chosen. */
  uploadPhoto(file: Blob, options?: PhotoUploadOptions): Promise<UploadedPhoto>;
  listTvSeries(): Promise<StaffTvSeries[]>;
  createTvSeries(input: TvSeriesInput): Promise<{ id: string }>;
  updateTvSeries(id: string, changes: Partial<TvSeriesInput>): Promise<void>;
  createTvEpisode(seriesId: string, input: TvEpisodeInput): Promise<{ id: string }>;
  updateTvEpisode(id: string, changes: Partial<Omit<TvEpisodeInput, 'number'>>): Promise<void>;
  /** Bookings QÉRA has sent to partners. Staff can answer for a partner who telephones instead of using the link. */
  listPartnerBookings(): Promise<StaffPartnerBooking[]>;
  settlePartnerBooking(id: string, answer: 'confirm' | 'decline', note?: string): Promise<void>;
  listServices(): Promise<StaffService[]>;
  createService(input: LifestyleServiceInput): Promise<{ id: string }>;
  updateService(id: string, changes: Partial<LifestyleServiceInput>): Promise<void>;
  createServicePackage(serviceId: string, input: ServicePackageInput): Promise<{ id: string }>;
  updateServicePackage(id: string, changes: Partial<ServicePackageInput>): Promise<void>;
  deleteServicePackage(id: string): Promise<void>;
  listServiceRequests(): Promise<StaffServiceRequest[]>;
  setServiceRequestStatus(id: string, status: ServiceRequestStatus): Promise<void>;
  /** Photographs for experiences, partners and services, and the library; filtered by area and item when given. */
  listPhotographs(filter?: { area?: PhotoArea; subjectId?: string }): Promise<StaffPhotograph[]>;
  /** Records a photograph already uploaded with uploadPhoto against an item, or in the library. */
  createPhotograph(input: PhotographInput): Promise<{ id: string }>;
  listPhotoSubjects(): Promise<PhotoSubjects>;
  /** Text, order, visibility, a recropped copy (imageId), or a move to another item or area. */
  updatePhotograph(id: string, changes: PhotographChanges): Promise<void>;
  deletePhotograph(id: string): Promise<void>;
  listHomeSlides(): Promise<StaffHomeSlide[]>;
  /** A photograph already uploaded with uploadImage, or a film by https link. */
  createHomeSlide(input: { kind: 'image'; imageId: string; caption?: string; position?: number } | { kind: 'video'; videoUrl: string; caption?: string; position?: number }): Promise<{ id: string }>;
  updateHomeSlide(id: string, changes: { caption?: string; position?: number; isActive?: boolean; imageId?: string }): Promise<void>;
  deleteHomeSlide(id: string): Promise<void>;
  /** The home page's collections, curated by the house, in the city being worked in. */
  listHomeCollections(): Promise<StaffHomeCollection[]>;
  /** The types of experience in the city, for choosing what a collection opens. */
  listCollectionCategories(): Promise<string[]>;
  createHomeCollection(input: HomeCollectionInput): Promise<StaffHomeCollection>;
  updateHomeCollection(id: string, changes: Partial<HomeCollectionInput>): Promise<StaffHomeCollection>;
  deleteHomeCollection(id: string): Promise<void>;
  listPartners(): Promise<StaffPartner[]>;
  createPartner(input: PartnerInput): Promise<{ id: string }>;
  updatePartner(id: string, changes: Partial<PartnerInput>): Promise<void>;
  createPrivilege(partnerId: string, input: PrivilegeInput): Promise<{ id: string }>;
  updatePrivilege(id: string, changes: Partial<PrivilegeInput>): Promise<void>;
  listClosures(): Promise<StaffClosure[]>;
  /** Erases a closed account's personal data now. Cannot be undone. */
  eraseClosedAccount(userId: string): Promise<void>;
  reinstateClosedAccount(userId: string): Promise<void>;
  listReports(): Promise<StaffReport[]>;
  /** Closes a report. `suspended` also suspends the reported member. */
  resolveReport(id: string, outcome: 'dismissed' | 'suspended'): Promise<void>;
  getDashboard(): Promise<StaffDashboard>;
  getInsights(query?: InsightQuery): Promise<StaffInsights>;
  /** The figures as a CSV file, for the same period. */
  insightsExportUrl(query?: InsightQuery): string;
  getReportSetting(): Promise<{ weeklyReport: boolean }>;
  setReportSetting(weeklyReport: boolean): Promise<{ weeklyReport: boolean }>;
  /** Emails this week's report for the city being viewed to the member of staff asking. */
  sendReportToMe(): Promise<{ sent: boolean }>;
  listRenewals(): Promise<{ upcoming: StaffRenewal[]; failing: StaffRenewal[]; lapsed: StaffRenewal[] }>;
  retryRenewal(memberId: string): Promise<{ paid: boolean; reason?: string }>;
  extendRenewal(memberId: string, days: number, reason: string): Promise<{ termEndsAt: string }>;
  listConciergeRequests(): Promise<StaffConciergeRequest[]>;
  getConciergeRequest(id: string): Promise<StaffConciergeRequest>;
  replyToConciergeRequest(id: string, body: string): Promise<StaffConciergeRequest>;
  setConciergeStatus(id: string, status: Exclude<ConciergeStatus, 'requested' | 'cancelled'>): Promise<StaffConciergeRequest>;
}

export function createAdminApi(options: HttpApiOptions): AdminApi {
  // The city staff are working in. A closed city can be chosen, to prepare it before it opens.
  let market: string | null = null;
  const request = createRequester({ ...options, getMarket: () => market });
  const id = encodeURIComponent;
  return {
    getSession: () => request('GET', '/admin/v1/session'),
    getQeraDashboard: (days = 30) => request('GET', `/admin/v1/qera/dashboard?days=${days}`),
    getQeraSettings: () => request('GET', '/admin/v1/qera/settings'),
    updateQeraSettings: (input) => request('PUT', '/admin/v1/qera/settings', input),
    listQeraPrompts: () => request('GET', '/admin/v1/qera/prompts'),
    createQeraPrompt: (input) => request('POST', '/admin/v1/qera/prompts', input),
    publishQeraPrompt: async (promptId) => { await request('POST', `/admin/v1/qera/prompts/${id(promptId ?? 'built-in')}/publish`); },
    listQeraKnowledge: () => request('GET', '/admin/v1/qera/knowledge'),
    createQeraKnowledge: (input) => request('POST', '/admin/v1/qera/knowledge', input),
    updateQeraKnowledge: (entryId, input) => request('PUT', `/admin/v1/qera/knowledge/${id(entryId)}`, input),
    deleteQeraKnowledge: async (entryId) => { await request('DELETE', `/admin/v1/qera/knowledge/${id(entryId)}`); },
    listQeraModelCalls: (failedOnly = false) => request('GET', `/admin/v1/qera/model-calls${failedOnly ? '?failed=true' : ''}`),
    listQeraEscalations: () => request('GET', '/admin/v1/qera/escalations'),
    listQeraConversations: () => request('GET', '/admin/v1/qera/conversations'),
    readQeraConversation: (userId, reason) => request('POST', `/admin/v1/qera/conversations/${id(userId)}/read`, { reason }),
    listMarkets: () => request('GET', '/admin/v1/markets'),
    createMarket: (input) => request('POST', '/admin/v1/markets', input),
    setMarketOpen: (marketId, isOpen) => request('PATCH', `/admin/v1/markets/${encodeURIComponent(marketId)}`, { isOpen }),
    listAnnouncements: () => request('GET', '/admin/v1/announcements'),
    createAnnouncement: (input) => request('POST', '/admin/v1/announcements', input),
    updateAnnouncement: (announcementId, changes) => request('PATCH', `/admin/v1/announcements/${id(announcementId)}`, changes),
    deleteAnnouncement: (announcementId) => request('DELETE', `/admin/v1/announcements/${id(announcementId)}`),
    listUpcomingCities: () => request('GET', '/admin/v1/upcoming-cities'),
    createUpcomingCity: (input) => request('POST', '/admin/v1/upcoming-cities', input),
    updateUpcomingCity: (cityId, changes) => request('PATCH', `/admin/v1/upcoming-cities/${id(cityId)}`, changes),
    deleteUpcomingCity: (cityId) => request('DELETE', `/admin/v1/upcoming-cities/${id(cityId)}`),
    listSectionCopy: () => request('GET', '/admin/v1/content/sections'),
    updateSectionCopy: (key, input) => request('PUT', `/admin/v1/content/sections/${encodeURIComponent(key)}`, input),
    resetSectionCopy: (key) => request('DELETE', `/admin/v1/content/sections/${encodeURIComponent(key)}`),
    setMarket: (slug) => { market = slug; },
    signIn: (email, code) => request('POST', '/admin/v1/session', code ? { email, code } : { email }),
    getAuthConfig: () => request('GET', '/v1/auth/config'),
    requestSignInCode: async (email) => { await request('POST', '/v1/auth/code', { email, purpose: 'staff' }); },
    signOut: () => request('DELETE', '/admin/v1/session'),
    getTwoFactor: () => request('GET', '/admin/v1/auth/2fa'),
    startTwoFactorSetup: (code) => request('POST', '/admin/v1/auth/2fa/setup', code ? { code } : {}),
    confirmTwoFactor: (code) => request('POST', '/admin/v1/auth/2fa/confirm', { code }),
    verifyTwoFactor: (code) => request('POST', '/admin/v1/auth/2fa/verify', { code }),
    newRecoveryCodes: (code) => request('POST', '/admin/v1/auth/2fa/recovery-codes', { code }),
    listStaff: () => request('GET', '/admin/v1/staff'),
    addStaff: (input) => request('POST', '/admin/v1/staff', input),
    updateStaff: (userId, input) => request('PATCH', `/admin/v1/staff/${id(userId)}`, input),
    listAudit: (f = {}) => request('GET', '/admin/v1/audit' + queryString(auditQuery(f))),
    auditExportUrl: (f = {}) => `${options.baseUrl.replace(/\/$/, '')}/admin/v1/audit/export${queryString(auditQuery(f))}`,
    verifyAudit: () => request('POST', '/admin/v1/audit/verify', {}),
    resetTwoFactor: (userId, reason) => request('POST', `/admin/v1/users/${encodeURIComponent(userId)}/two-factor/reset`, { reason }),
    listApplications: (status) => request('GET', '/admin/v1/applications' + queryString({ status })),
    reviewApplication: (applicationId, status, note) => request('POST', `/admin/v1/applications/${id(applicationId)}/review`, { status, note }),
    approveApplication: (applicationId, tierId, discount, charterMonths) => request('POST', `/admin/v1/applications/${id(applicationId)}/approve`, { tierId, discount, charterMonths }),
    listTiers: () => request('GET', '/admin/v1/tiers'),
    listApplicationQuestions: () => request('GET', '/admin/v1/application/questions'),
    updateBuiltinQuestion: (key, input) => request('PUT', `/admin/v1/application/questions/builtin/${encodeURIComponent(key)}`, input),
    resetBuiltinQuestion: (key) => request('DELETE', `/admin/v1/application/questions/builtin/${encodeURIComponent(key)}`),
    createApplicationQuestion: (input) => request('POST', '/admin/v1/application/questions', input),
    updateApplicationQuestion: (questionId, changes) => request('PATCH', `/admin/v1/application/questions/${id(questionId)}`, changes),
    listAllTiers: () => request('GET', '/admin/v1/tiers/all'),
    createTier: (input) => request('POST', '/admin/v1/tiers', input),
    updateTier: (tierId, changes) => request('PATCH', `/admin/v1/tiers/${id(tierId)}`, changes),
    listPayments: (q = {}) => request('GET', `/admin/v1/payments${queryString({ status: q.status, offset: q.offset === undefined ? undefined : String(q.offset), limit: q.limit === undefined ? undefined : String(q.limit) })}`),
    paymentsExportUrl: () => `${options.baseUrl.replace(/\/$/, '')}/admin/v1/payments/export`,
    finance: (method, path, body) => request(method, `/admin/v1/finance${path}`, body),
    financeUrl: (path) => `${options.baseUrl.replace(/\/$/, '')}/admin/v1/finance${path}`,
    call: (method, path, body) => request(method, `/admin/v1${path}`, body),
    url: (path) => `${options.baseUrl.replace(/\/$/, '')}/admin/v1${path}`,
    membersExportUrl: () => `${options.baseUrl.replace(/\/$/, '')}/admin/v1/members/export`,
    listMembers: () => request('GET', '/admin/v1/members'),
    setMemberStatus: (memberId, status) => request('POST', `/admin/v1/members/${id(memberId)}/status`, { status }),
    setMemberRole: (memberId, role, granted) => request('POST', `/admin/v1/members/${id(memberId)}/roles`, { role, granted }),
    listExperiences: () => request('GET', '/admin/v1/experiences'),
    createExperience: (input) => request('POST', '/admin/v1/experiences', input),
    updateExperience: (experienceId, changes) => request('PATCH', `/admin/v1/experiences/${id(experienceId)}`, changes),
    inviteMember: (experienceId, memberId) => request('POST', `/admin/v1/experiences/${id(experienceId)}/invitations`, { memberId }),
    listGuests: (experienceId) => request('GET', `/admin/v1/experiences/${id(experienceId)}/guests`),
    decideBooking: (bookingId, decision) => request('POST', `/admin/v1/bookings/${id(bookingId)}/decision`, { decision }),
    cancelBooking: (bookingId, input) => request('POST', `/admin/v1/bookings/${id(bookingId)}/cancel`, input),
    cancelExperience: (experienceId, reason) => request('POST', `/admin/v1/experiences/${id(experienceId)}/cancel`, { reason }),
    refundPayment: (paymentId, input) => request('POST', `/admin/v1/payments/${id(paymentId)}/refund`, input),
    checkIn: (ticketCode) => request('POST', '/admin/v1/check-in', { ticketCode }),
    listBusinessListings: () => request('GET', '/admin/v1/business/listings'),
    reviewListing: (listingId, decision, note) => request('POST', `/admin/v1/business/listings/${id(listingId)}/review`, { decision, note }),
    editListing: (listingId, changes) => request('PATCH', `/admin/v1/business/listings/${id(listingId)}`, changes),
    listBusinessUpdates: () => request('GET', '/admin/v1/business/updates'),
    createBusinessUpdate: (input) => request('POST', '/admin/v1/business/updates', input),
    updateBusinessUpdate: (updateId, changes) => request('PATCH', `/admin/v1/business/updates/${id(updateId)}`, changes),
    deleteBusinessUpdate: (updateId) => request('DELETE', `/admin/v1/business/updates/${id(updateId)}`),
    listRmEnquiries: () => request('GET', '/admin/v1/business/enquiries'),
    replyToRmEnquiry: (enquiryId, body) => request('POST', `/admin/v1/business/enquiries/${id(enquiryId)}/reply`, { body }),
    closeRmEnquiry: (enquiryId) => request('POST', `/admin/v1/business/enquiries/${id(enquiryId)}/close`),
    listIntroductions: () => request('GET', '/admin/v1/business/introductions'),
    handleIntroduction: (introductionId, decision) => request('POST', `/admin/v1/business/introductions/${id(introductionId)}/handle`, { decision }),
    listProducts: () => request('GET', '/admin/v1/products'),
    createProduct: (input) => request('POST', '/admin/v1/products', input),
    updateProduct: (productId, changes) => request('PATCH', `/admin/v1/products/${id(productId)}`, changes),
    listOrders: () => request('GET', '/admin/v1/orders'),
    advanceOrder: (orderId, input) => request('POST', `/admin/v1/orders/${id(orderId)}/advance`, input ?? {}),
    addOrderNote: (orderId, note) => request('POST', `/admin/v1/orders/${id(orderId)}/notes`, { note }),
    cancelOrder: (orderId, reason) => request('POST', `/admin/v1/orders/${id(orderId)}/cancel`, { reason }),
    listDeliveryOptions: () => request('GET', '/admin/v1/delivery-options'),
    createDeliveryOption: (input) => request('POST', '/admin/v1/delivery-options', input),
    updateDeliveryOption: (optionId, changes) => request('PATCH', `/admin/v1/delivery-options/${id(optionId)}`, changes),
    uploadImage: (contentType, dataBase64) => request('POST', '/admin/v1/media', { contentType, dataBase64 }),
    uploadPhoto: (file, o = {}) => request('POST', '/admin/v1/photos' + queryString({ maxEdge: o.maxEdge?.toString(), quality: o.quality?.toString(), crop: o.crop ? [o.crop.x, o.crop.y, o.crop.width, o.crop.height].map((n) => n.toFixed(5)).join(',') : undefined }), file),
    listTvSeries: () => request('GET', '/admin/v1/tv/series'),
    createTvSeries: (input) => request('POST', '/admin/v1/tv/series', input),
    updateTvSeries: (seriesId, changes) => request('PATCH', `/admin/v1/tv/series/${id(seriesId)}`, changes),
    createTvEpisode: (seriesId, input) => request('POST', `/admin/v1/tv/series/${id(seriesId)}/episodes`, input),
    updateTvEpisode: (episodeId, changes) => request('PATCH', `/admin/v1/tv/episodes/${id(episodeId)}`, changes),
    listPartnerBookings: () => request('GET', '/admin/v1/partner-bookings'),
    settlePartnerBooking: (bookingId, answer, note) => request('POST', `/admin/v1/partner-bookings/${id(bookingId)}/settle`, { answer, note: note ?? '' }),
    listServices: () => request('GET', '/admin/v1/services'),
    createService: (input) => request('POST', '/admin/v1/services', input),
    updateService: (serviceId, changes) => request('PATCH', `/admin/v1/services/${id(serviceId)}`, changes),
    createServicePackage: (serviceId, input) => request('POST', `/admin/v1/services/${id(serviceId)}/packages`, input),
    updateServicePackage: (packageId, changes) => request('PATCH', `/admin/v1/service-packages/${id(packageId)}`, changes),
    deleteServicePackage: (packageId) => request('DELETE', `/admin/v1/service-packages/${id(packageId)}`),
    listServiceRequests: () => request('GET', '/admin/v1/service-requests'),
    setServiceRequestStatus: (requestId, status) => request('POST', `/admin/v1/service-requests/${id(requestId)}/status`, { status }),
    listPhotographs: (f = {}) => request('GET', '/admin/v1/photographs' + queryString({ area: f.area, subjectId: f.subjectId })),
    createPhotograph: (input) => request('POST', '/admin/v1/photographs', input),
    listPhotoSubjects: () => request('GET', '/admin/v1/photographs/subjects'),
    updatePhotograph: (photoId, changes) => request('PATCH', `/admin/v1/photographs/${id(photoId)}`, changes),
    deletePhotograph: (photoId) => request('DELETE', `/admin/v1/photographs/${id(photoId)}`),
    listHomeSlides: () => request('GET', '/admin/v1/home-slides'),
    createHomeSlide: (input) => request('POST', '/admin/v1/home-slides', input),
    updateHomeSlide: (slideId, changes) => request('PATCH', `/admin/v1/home-slides/${id(slideId)}`, changes),
    deleteHomeSlide: (slideId) => request('DELETE', `/admin/v1/home-slides/${id(slideId)}`),
    listHomeCollections: () => request('GET', '/admin/v1/home-collections'),
    listCollectionCategories: () => request('GET', '/admin/v1/home-collections/categories'),
    createHomeCollection: (input) => request('POST', '/admin/v1/home-collections', input),
    updateHomeCollection: (collectionId, changes) => request('PATCH', `/admin/v1/home-collections/${id(collectionId)}`, changes),
    deleteHomeCollection: (collectionId) => request('DELETE', `/admin/v1/home-collections/${id(collectionId)}`),
    listPartners: () => request('GET', '/admin/v1/partners'),
    createPartner: (input) => request('POST', '/admin/v1/partners', input),
    updatePartner: (partnerId, changes) => request('PATCH', `/admin/v1/partners/${id(partnerId)}`, changes),
    createPrivilege: (partnerId, input) => request('POST', `/admin/v1/partners/${id(partnerId)}/privileges`, input),
    updatePrivilege: (privilegeId, changes) => request('PATCH', `/admin/v1/privileges/${id(privilegeId)}`, changes),
    listClosures: () => request('GET', '/admin/v1/account-closures'),
    eraseClosedAccount: (userId) => request('POST', `/admin/v1/account-closures/${id(userId)}/erase`),
    reinstateClosedAccount: (userId) => request('POST', `/admin/v1/account-closures/${id(userId)}/reinstate`),
    listReports: () => request('GET', '/admin/v1/reports'),
    resolveReport: (reportId, outcome) => request('POST', `/admin/v1/reports/${id(reportId)}/resolve`, { outcome }),
    getDashboard: () => request('GET', '/admin/v1/dashboard'),
    getInsights: (q = {}) => request('GET', `/admin/v1/insights${queryString(insightQuery(q))}`),
    insightsExportUrl: (q = {}) => `${options.baseUrl.replace(/\/$/, '')}/admin/v1/insights/export${queryString(insightQuery(q))}`,
    getReportSetting: () => request('GET', '/admin/v1/insights/report'),
    setReportSetting: (weeklyReport) => request('PUT', '/admin/v1/insights/report', { weeklyReport }),
    sendReportToMe: () => request('POST', '/admin/v1/insights/report/send'),
    listRenewals: () => request('GET', '/admin/v1/renewals'),
    retryRenewal: (memberId) => request('POST', `/admin/v1/renewals/${id(memberId)}/retry`),
    extendRenewal: (memberId, days, reason) => request('POST', `/admin/v1/renewals/${id(memberId)}/extend`, { days, reason }),
    listConciergeRequests: () => request('GET', '/admin/v1/concierge-requests'),
    getConciergeRequest: (requestId) => request('GET', `/admin/v1/concierge-requests/${id(requestId)}`),
    replyToConciergeRequest: (requestId, body) => request('POST', `/admin/v1/concierge-requests/${id(requestId)}/reply`, { body }),
    setConciergeStatus: (requestId, status) => request('POST', `/admin/v1/concierge-requests/${id(requestId)}/status`, { status }),
  };
}
