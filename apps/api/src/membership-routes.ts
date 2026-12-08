/**
 * Routes for the membership ecosystem (memberships.ts, membership-commerce.ts).
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { requireStaff } from './context.ts';
import type { Db } from './db.ts';
import { conflict, unauthenticated } from './errors.ts';
import * as mc from './membership-commerce.ts';
import * as ms from './memberships.ts';
import type { PaymentProvider } from './payments.ts';

const noContent = async (work: Promise<unknown>, reply: FastifyReply) => { await work; return reply.status(204).send(); };

export function registerMembershipRoutes(app: FastifyInstance, db: Db, payments: PaymentProvider, webUrl: string): void {
  // Public: the catalogue, the recommendation and corporate enquiries.
  app.get('/v1/memberships/catalogue', (r) => ms.catalogue(db, r.ctx));
  app.post('/v1/memberships/recommend', (r) => ms.recommend(db, r.ctx, r.body));
  app.post('/v1/memberships/corporate-enquiry', (r) => mc.corporateEnquiry(db, r.ctx, r.body));

  // Signed in: what I hold, may use, my wallet and cards; quotes, purchases and changes.
  app.get('/v1/memberships/mine', (r) => ms.myMemberships(db, r.ctx));
  app.get('/v1/memberships/entitlements', (r) => ms.myEntitlements(db, r.ctx));
  app.get('/v1/memberships/wallet', (r) => ms.myWallet(db, r.ctx));
  app.get('/v1/memberships/cards', (r) => ms.myCards(db, r.ctx));
  app.post('/v1/memberships/quote', (r) => ms.quote(db, r.ctx, r.body).then(({ product: _p, campaignId: _c, ...q }) => q));
  app.post('/v1/memberships/purchase', async (r) => {
    const started = await ms.startPurchase(db, r.ctx, r.body);
    return { ...started, checkout: started.paymentId ? (payments.hosted ? 'hosted' : 'direct') : 'none' };
  });
  // Direct payment, where the provider has no hosted checkout. With a hosted checkout, use /v1/payments/checkout.
  app.post<{ Params: { id: string } }>('/v1/memberships/:id/pay', async (r) => {
    if (!r.ctx.userId) throw unauthenticated();
    if (payments.hosted) throw conflict('Please pay through the secure checkout.');
    return ms.payDirect(db, r.ctx, payments, r.params.id);
  });
  app.post('/v1/memberships/residency-application', (r) => ms.applyForResidency(db, r.ctx, r.body));
  app.post<{ Params: { id: string } }>('/v1/memberships/:id', (r) => ms.changeMembership(db, r.ctx, r.params.id, r.body));

  // Partner Portal: offers, scanning cards and redeeming.
  app.get<{ Params: { id: string } }>('/v1/qera/partner/:id/offers', (r) => mc.partnerOffers(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string } }>('/v1/qera/partner/:id/offers', (r) => mc.createPartnerOffer(db, r.ctx, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/v1/qera/partner/:id/verify', (r) => mc.partnerVerify(db, r.ctx, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/v1/qera/partner/:id/redeem', (r) => mc.partnerRedeem(db, r.ctx, r.params.id, r.body));

  // Staff: the Membership Management Centre.
  app.get('/admin/v1/membership/dashboard', (r) => mc.dashboard(db, r.ctx));
  app.get('/admin/v1/membership/products', (r) => ms.listProductsForStaff(db, r.ctx));
  app.put<{ Params: { id: string } }>('/admin/v1/membership/products/:id', (r) => ms.updateProduct(db, r.ctx, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/products/:id/status', (r) => ms.setProductStatus(db, r.ctx, r.params.id, r.body));
  app.get<{ Params: { id: string } }>('/admin/v1/membership/products/:id/versions', (r) => ms.productVersions(db, r.ctx, r.params.id));
  app.get('/admin/v1/membership/settings', (r) => ms.getSettings(db, r.ctx));
  app.put('/admin/v1/membership/settings', (r) => ms.updateSettings(db, r.ctx, r.body));
  app.get<{ Querystring: { q?: string } }>('/admin/v1/membership/people', (r) => mc.searchPeople(db, r.ctx, (r.query.q ?? '').slice(0, 80)));
  app.get<{ Params: { id: string } }>('/admin/v1/membership/people/:id', (r) => ms.memberRecord(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/people/:id/credits', (r) => ms.adjustCredits(db, r.ctx, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/people/:id/charter', (r) => ms.setCharter(db, r.ctx, r.params.id, r.body));
  app.get('/admin/v1/membership/applications', (r) => ms.listApplications(db, r.ctx));
  app.post('/admin/v1/membership/grants', (r) => ms.grantMembership(db, r.ctx, r.body));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/memberships/:id/status', (r) => ms.setMembershipStatus(db, r.ctx, r.params.id, r.body));
  app.post('/admin/v1/membership/verify', async (r) => { requireStaff(r.ctx, 'admin.members.manage'); const { userId: _u, ...check } = await ms.verifyCredential(db, String((r.body as { token?: string } | null)?.token ?? ''), null); return check; });
  app.get('/admin/v1/membership/campaigns', (r) => mc.listCampaigns(db, r.ctx));
  app.post('/admin/v1/membership/campaigns', (r) => mc.saveCampaign(db, r.ctx, null, r.body));
  app.put<{ Params: { id: string } }>('/admin/v1/membership/campaigns/:id', (r) => mc.saveCampaign(db, r.ctx, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/campaigns/:id/status', (r) => mc.setCampaignStatus(db, r.ctx, r.params.id, r.body));
  app.get('/admin/v1/membership/affiliates', (r) => mc.listAffiliates(db, r.ctx, webUrl));
  app.post('/admin/v1/membership/affiliates', (r) => mc.saveAffiliate(db, r.ctx, null, r.body));
  app.put<{ Params: { id: string } }>('/admin/v1/membership/affiliates/:id', (r) => mc.saveAffiliate(db, r.ctx, r.params.id, r.body));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/affiliates/:id/status', (r, reply) => noContent(mc.setAffiliateStatus(db, r.ctx, r.params.id, r.body), reply));
  app.get<{ Params: { id: string } }>('/admin/v1/membership/affiliates/:id/statement', (r) => mc.affiliateStatement(db, r.ctx, r.params.id));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/commissions/:id', (r, reply) => noContent(mc.setCommission(db, r.ctx, r.params.id, r.body), reply));
  app.get('/admin/v1/membership/corporate', (r) => mc.listCorporate(db, r.ctx));
  app.patch<{ Params: { id: string } }>('/admin/v1/membership/corporate/:id', (r, reply) => noContent(mc.updateCorporate(db, r.ctx, r.params.id, r.body), reply));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/corporate/:id/seats', (r, reply) => noContent(mc.assignSeat(db, r.ctx, r.params.id, r.body), reply));
  app.get('/admin/v1/membership/partner-offers', (r) => mc.listOffersForStaff(db, r.ctx));
  app.post<{ Params: { id: string } }>('/admin/v1/membership/partner-offers/:id', (r, reply) => noContent(mc.decideOffer(db, r.ctx, r.params.id, r.body), reply));
}
