import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import { catchError } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { MediaAsset } from './media';

/** Nigeria phones → prefer 11 digits starting with 0. */
function normalizeNgPhone(raw: string) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) return digits;
  if (digits.length === 13 && digits.startsWith('234')) return `0${digits.slice(3)}`;
  if (digits.length === 10) return `0${digits}`;
  return digits;
}

function sellerAuthIdentifiers(phone: string) {
  const normalized = normalizeNgPhone(phone);
  const bare = normalized.startsWith('0') ? normalized.slice(1) : normalized;
  return [
    `${normalized}@sellers.oja.local`,
    `${bare}@sellers.oja.local`,
    `oja${normalized}`,
    `oja${bare}`,
  ].filter((v, i, all) => v && all.indexOf(v) === i);
}
import {
  Address,
  AdminNotification,
  AdminOverview,
  AdminPeek,
  AiCrew,
  AiJob,
  AuditLogRow,
  SupportTicket,
  AdminPayoutRequest,
  AuthResponse,
  AuthUser,
  BuyerVerifyPending,
  Cart,
  CampusRequest,
  Category,
  SocialStatus,
  StallWallet,
  HomepageSlide,
  FeeLedger,
  HomepageShelf,
  ListResponse,
  Order,
  Product,
  Review,
  RunnerWallet,
  SalesBook,
  SalesRange,
  Shop,
  ShopMoneyRow,
  SmsTemplate,
  AdminSettings,
  StallPlans,
  University,
  WaChatMessage,
  WaChatThread,
} from './models';

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly base = environment.apiUrl;

  universities(quiet = false) {
    return this.http.get<ListResponse<University>>(
      `${this.base}/api/universities?pagination[pageSize]=200&sort=name:asc&populate[cover]=true`,
      this.publicOpts(quiet),
    );
  }

  categories(quiet = false) {
    return this.http.get<ListResponse<Category>>(
      `${this.base}/api/categories?populate[image]=true&sort=name:asc`,
      this.publicOpts(quiet),
    );
  }

  products(opts?: { universityId?: string; categoryId?: string; q?: string }, quiet = false) {
    const params = new URLSearchParams();
    params.set('populate[category]', 'true');
    params.set('populate[image]', 'true');
    params.set('populate[gallery]', 'true');
    params.set('populate[shop][populate]', 'university');
    if (opts?.categoryId) params.set('filters[category][documentId][$eq]', opts.categoryId);
    if (opts?.universityId) params.set('filters[shop][university][documentId][$eq]', opts.universityId);
    if (opts?.q?.trim()) params.set('filters[name][$containsi]', opts.q.trim());
    return this.http.get<ListResponse<Product>>(
      `${this.base}/api/products?${params.toString()}`,
      this.publicOpts(quiet),
    );
  }

  product(documentId: string) {
    const withGallery = new URLSearchParams();
    withGallery.set('populate[image]', 'true');
    withGallery.set('populate[gallery]', 'true');
    withGallery.set('populate[category]', 'true');
    withGallery.set('populate[shop][populate]', 'university');

    const basic = new URLSearchParams();
    basic.set('populate[image]', 'true');
    basic.set('populate[category]', 'true');
    basic.set('populate[shop][populate]', 'university');

    return this.http
      .get<{ data: Product }>(`${this.base}/api/products/${documentId}?${withGallery.toString()}`)
      .pipe(
        catchError(() =>
          this.http.get<{ data: Product }>(`${this.base}/api/products/${documentId}?${basic.toString()}`),
        ),
      );
  }

  shops(opts?: { universityId?: string }, quiet = false) {
    const params = new URLSearchParams();
    params.set('populate[university]', 'true');
    params.set('populate[cover]', 'true');
    if (opts?.universityId) params.set('filters[university][documentId][$eq]', opts.universityId);
    return this.http.get<ListResponse<Shop>>(
      `${this.base}/api/shops?${params.toString()}`,
      this.publicOpts(quiet),
    );
  }

  /** Ada-curated landing shelf: up to 4 stalls + student reviews. */
  homepage(quiet = false) {
    return this.http.get<{ data: HomepageShelf }>(
      `${this.base}/api/shops/homepage`,
      this.publicOpts(quiet),
    );
  }

  incomingShops(opts?: { universityId?: string }, quiet = false) {
    const params = new URLSearchParams();
    if (opts?.universityId) params.set('universityId', opts.universityId);
    const q = params.toString();
    return this.http.get<ListResponse<Shop>>(
      `${this.base}/api/shops/incoming${q ? `?${q}` : ''}`,
      this.publicOpts(quiet),
    );
  }

  shop(documentId: string) {
    return this.http.get<{ data: Shop }>(
      `${this.base}/api/shops/${documentId}?populate[cover]=true&populate[university]=true&populate[products][populate][image]=true&populate[products][populate][gallery]=true`,
    );
  }

  register(input: { phone: string; password: string; name: string; email?: string }) {
    const digits = normalizeNgPhone(input.phone);
    const email = String(input.email || '').trim().toLowerCase();
    return this.http
      .post<AuthResponse>(`${this.base}/api/auth/seller/register`, {
        phone: digits,
        password: input.password,
        name: input.name,
        ...(email ? { email } : {}),
      })
      .pipe(
        catchError((err) => {
          const status = err?.status;
          // Older API builds won't have /auth/seller/register yet.
          if (status !== 404 && status !== 405) {
            return throwError(() => err);
          }
          return this.http.post<AuthResponse>(`${this.base}/api/auth/local/register`, {
            username: `oja${digits}`,
            email: `${digits}@sellers.oja.local`,
            password: input.password,
          });
        }),
      );
  }

  login(input: { phone: string; password: string }) {
    const phone = normalizeNgPhone(input.phone);
    const password = input.password;
    // Prefer dedicated seller login when API has it; fall back to Strapi local + phone variants.
    return this.http
      .post<AuthResponse>(`${this.base}/api/auth/seller/login`, { phone, password })
      .pipe(
        catchError((err) => {
          const status = err?.status;
          // Older API builds won't have /auth/seller/login yet.
          if (status !== 404 && status !== 405) {
            return throwError(() => err);
          }
          return this.loginSellerLocal(phone, password);
        }),
      );
  }

  sellerForgotPassword(identifier: string) {
    const raw = String(identifier || '').trim();
    const body = raw.includes('@')
      ? { email: raw.toLowerCase() }
      : { phone: normalizeNgPhone(raw) };
    return this.http.post<{
      data: { ok: boolean; message: string; emailSent?: boolean; smsSent?: boolean };
    }>(`${this.base}/api/auth/seller/forgot-password`, body);
  }

  sellerResetPassword(input: { phone?: string; email?: string; identifier?: string; code: string; password: string }) {
    const raw = String(input.identifier || input.email || input.phone || '').trim();
    const body = raw.includes('@')
      ? { email: raw.toLowerCase(), code: input.code, password: input.password }
      : { phone: normalizeNgPhone(raw), code: input.code, password: input.password };
    return this.http.post<AuthResponse>(`${this.base}/api/auth/seller/reset-password`, body);
  }

  buyerForgotPassword(identifier: string) {
    const raw = String(identifier || '').trim();
    const body = raw.includes('@')
      ? { email: raw.toLowerCase() }
      : { phone: normalizeNgPhone(raw) };
    return this.http.post<{
      data: { ok: boolean; message: string; emailSent?: boolean };
    }>(`${this.base}/api/auth/buyer/forgot-password`, body);
  }

  buyerResetPassword(input: { phone?: string; email?: string; identifier?: string; code: string; password: string }) {
    const raw = String(input.identifier || input.email || input.phone || '').trim();
    const body = raw.includes('@')
      ? { email: raw.toLowerCase(), code: input.code, password: input.password }
      : { phone: normalizeNgPhone(raw), code: input.code, password: input.password };
    return this.http.post<AuthResponse>(`${this.base}/api/auth/buyer/reset-password`, body);
  }

  adminResetSellerPassword(token: string, shopId: string, password: string) {
    return this.http.post<{ data: { ok: boolean; message?: string } }>(
      `${this.base}/api/admin/shops/${shopId}/reset-password`,
      { data: { password } },
      { headers: this.auth(token) },
    );
  }

  private loginSellerLocal(phone: string, password: string): Observable<AuthResponse> {
    const identifiers = sellerAuthIdentifiers(phone);
    const attempt = (index: number): Observable<AuthResponse> => {
      if (index >= identifiers.length) {
        return throwError(() => ({
          error: { error: { message: 'No seller account for that phone. Sign up as a stall first.' } },
        }));
      }
      return this.http
        .post<AuthResponse>(`${this.base}/api/auth/local`, {
          identifier: identifiers[index],
          password,
        })
        .pipe(catchError(() => attempt(index + 1)));
    };
    return attempt(0);
  }

  loginAdmin(input: { email: string; password: string }) {
    return this.http.post<AuthResponse>(`${this.base}/api/auth/local`, {
      identifier: input.email,
      password: input.password,
    });
  }

  adminOverview(token: string, range: SalesRange) {
    return this.http.get<{ data: AdminOverview }>(`${this.base}/api/admin/overview?range=${range}`, {
      headers: this.auth(token),
    });
  }

  adminShopsMoney(token: string, range: SalesRange) {
    return this.http.get<{ data: ShopMoneyRow[]; meta: { range: SalesRange; count: number } }>(
      `${this.base}/api/admin/shops/money?range=${range}`,
      { headers: this.auth(token) },
    );
  }

  adminSetShopStatus(token: string, shopId: string, status: 'pending' | 'live' | 'suspended') {
    return this.http.put(
      `${this.base}/api/admin/shops/${shopId}/status`,
      { data: { status } },
      { headers: this.auth(token) },
    );
  }

  adminSetSubscription(
    token: string,
    shopId: string,
    input: { subscriptionPlan?: string; subscriptionStatus?: string; subscriptionEndsAt?: string | null },
  ) {
    return this.http.put(
      `${this.base}/api/admin/shops/${shopId}/subscription`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminRemind(token: string, shopId: string) {
    return this.http.post<{ data: AdminNotification }>(
      `${this.base}/api/admin/shops/${shopId}/remind`,
      {},
      { headers: this.auth(token) },
    );
  }

  adminNotifications(token: string) {
    return this.http.get<ListResponse<AdminNotification>>(`${this.base}/api/admin/notifications`, {
      headers: this.auth(token),
    });
  }

  adminMarkNotificationsRead(token: string, id?: string) {
    return this.http.post<{ data: { marked: number } }>(
      `${this.base}/api/admin/notifications/read`,
      { data: id ? { id } : {} },
      { headers: this.auth(token) },
    );
  }

  adminSettings(token: string) {
    return this.http.get<{ data: AdminSettings }>(`${this.base}/api/admin/settings`, {
      headers: this.auth(token),
    });
  }

  adminSaveSettings(
    token: string,
    input: {
      smsMode?: 'sandbox' | 'live';
      smsSecretKey?: string;
      paystackEnabled?: boolean;
      paystackMode?: 'test' | 'live';
      paystackPublicKey?: string;
      paystackSecretKey?: string;
      ojaFeePercent?: number;
      buyerFeeEnabled?: boolean;
      buyerFeeFlatNaira?: number;
      buyerFeePercent?: number;
      buyerFeeCapNaira?: number;
      buyerFeeMinNetNaira?: number;
      deliveryFeeNaira?: number;
      deliveryMinCartNaira?: number;
      ojaDeliveryCutPercent?: number;
      vendorMinWithdrawNaira?: number;
      runnerMinWithdrawNaira?: number;
      monthlyPlanNaira?: number;
      semesterPlanNaira?: number;
      yearlyPlanNaira?: number;
      smsEnabled?: boolean;
      smsSenderId?: string;
      whatsappEnabled?: boolean;
      whatsappPhoneNumberId?: string;
      whatsappBusinessAccountId?: string;
      whatsappVerifyToken?: string;
      whatsappAccessToken?: string;
      whatsappOrderTemplate?: string;
      whatsappTemplateLanguage?: string;
    },
  ) {
    return this.http.put<{ data: AdminSettings }>(
      `${this.base}/api/admin/settings`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminTestWhatsApp(
    token: string,
    input: { phone: string; message?: string; template?: string; language?: string; bodyParams?: string[] },
  ) {
    return this.http.post<{ data: { messageId?: string; to?: string; waMe?: string; template?: string } }>(
      `${this.base}/api/admin/whatsapp/test`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminWhatsAppChats(token: string) {
    return this.http.get<{ data: WaChatThread[] }>(`${this.base}/api/admin/whatsapp/chats`, {
      headers: this.auth(token),
    });
  }

  adminWhatsAppChat(token: string, waFrom: string) {
    return this.http.get<{ data: { thread: WaChatThread; messages: WaChatMessage[] } }>(
      `${this.base}/api/admin/whatsapp/chats/${encodeURIComponent(waFrom)}`,
      { headers: this.auth(token) },
    );
  }

  adminWhatsAppChatReply(token: string, waFrom: string, message: string) {
    return this.http.post<{ data: { messageId?: string; to?: string; messages: WaChatMessage[] } }>(
      `${this.base}/api/admin/whatsapp/chats/${encodeURIComponent(waFrom)}/reply`,
      { data: { message } },
      { headers: this.auth(token) },
    );
  }

  adminBroadcastSms(
    token: string,
    input: { message: string; audience: 'all' | 'campus' | 'expiring'; universityId?: string },
  ) {
    return this.http.post<{ data: { recipients: number; sent: number; senderId: string } }>(
      `${this.base}/api/admin/sms/broadcast`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminCategories(token: string) {
    return this.http.get<ListResponse<Category>>(`${this.base}/api/admin/categories`, {
      headers: this.auth(token),
    });
  }

  adminSaveCategory(
    token: string,
    input: { documentId?: string; name: string; slug?: string; blurb?: string; image?: number },
  ) {
    return this.http.post<{ data: Category }>(
      `${this.base}/api/admin/categories`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminDeleteCategory(token: string, id: string) {
    return this.http.delete(`${this.base}/api/admin/categories/${id}`, { headers: this.auth(token) });
  }

  adminUniversities(token: string) {
    return this.http.get<ListResponse<University>>(`${this.base}/api/admin/universities`, {
      headers: this.auth(token),
    });
  }

  adminSaveUniversity(
    token: string,
    input: {
      documentId?: string;
      name: string;
      slug?: string;
      location: string;
      latitude: number;
      longitude: number;
    },
  ) {
    return this.http.post<{ data: University }>(
      `${this.base}/api/admin/universities`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminDeleteUniversity(token: string, id: string) {
    return this.http.delete(`${this.base}/api/admin/universities/${id}`, { headers: this.auth(token) });
  }

  adminGeocodeCampus(token: string, q: string) {
    const params = new URLSearchParams({ q });
    return this.http.get<{
      data: { location: string; latitude: number; longitude: number; label?: string };
    }>(`${this.base}/api/admin/universities/geocode?${params}`, { headers: this.auth(token) });
  }

  submitCampusRequest(input: {
    schoolName: string;
    cityOrState?: string;
    email: string;
    intent: 'buy' | 'sell' | 'both';
    note?: string;
  }) {
    return this.http.post<{ data: CampusRequest }>(`${this.base}/api/campus-requests`, { data: input });
  }

  adminCampusRequests(token: string) {
    return this.http.get<ListResponse<CampusRequest>>(`${this.base}/api/admin/campus-requests`, {
      headers: this.auth(token),
    });
  }

  adminSetCampusRequestStatus(token: string, id: string, status: CampusRequest['status']) {
    return this.http.put<{ data: CampusRequest }>(
      `${this.base}/api/admin/campus-requests/${id}/status`,
      { data: { status } },
      { headers: this.auth(token) },
    );
  }

  homepageSlides(quiet = false) {
    return this.http.get<ListResponse<HomepageSlide>>(
      `${this.base}/api/homepage/slides`,
      this.publicOpts(quiet),
    );
  }

  adminHomepageSlides(token: string) {
    return this.http.get<ListResponse<HomepageSlide>>(`${this.base}/api/admin/homepage-slides`, {
      headers: this.auth(token),
    });
  }

  adminSaveHomepageSlide(
    token: string,
    input: {
      documentId?: string;
      title: string;
      subtitle?: string;
      ctaLabel?: string;
      ctaHref?: string;
      imageUrl?: string;
      image?: number;
      sortOrder?: number;
      active?: boolean;
    },
  ) {
    return this.http.post<{ data: HomepageSlide }>(
      `${this.base}/api/admin/homepage-slides`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminDeleteHomepageSlide(token: string, id: string) {
    return this.http.delete(`${this.base}/api/admin/homepage-slides/${id}`, { headers: this.auth(token) });
  }

  adminSaveShopBank(
    token: string,
    shopId: string,
    input: { bankName: string; bankCode: string; accountName: string; accountNumber: string },
  ) {
    return this.http.put(
      `${this.base}/api/admin/shops/${shopId}/bank`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminSyncShopPaystack(token: string, shopId: string) {
    return this.http.post(`${this.base}/api/admin/shops/${shopId}/paystack`, {}, { headers: this.auth(token) });
  }

  adminFeeLedger(token: string, range: SalesRange) {
    return this.http.get<{ data: FeeLedger }>(`${this.base}/api/admin/fees?range=${range}`, {
      headers: this.auth(token),
    });
  }

  adminAuditLogs(token: string) {
    return this.http.get<ListResponse<AuditLogRow>>(`${this.base}/api/admin/audit`, {
      headers: this.auth(token),
    });
  }

  adminAiCrew(token: string) {
    return this.http.get<{ data: AiCrew }>(`${this.base}/api/admin/ai/crew`, {
      headers: this.auth(token),
    });
  }

  adminAiJobs(token: string) {
    return this.http.get<ListResponse<AiJob>>(`${this.base}/api/admin/ai/jobs`, {
      headers: this.auth(token),
    });
  }

  adminAiRun(token: string, input: { message: string; jobType?: string; ticketId?: string }) {
    return this.http.post<{ data: AiJob; meta?: { result?: unknown; ticket?: SupportTicket } }>(
      `${this.base}/api/admin/ai/run`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminAiTickets(token: string) {
    return this.http.get<ListResponse<SupportTicket>>(`${this.base}/api/admin/ai/tickets`, {
      headers: this.auth(token),
    });
  }

  adminDecideTicket(token: string, ticketId: string, decision: 'approve' | 'reject' | 'done', note = '') {
    return this.http.post<{ data: SupportTicket }>(
      `${this.base}/api/admin/ai/tickets/${ticketId}/decide`,
      { data: { decision, note } },
      { headers: this.auth(token) },
    );
  }

  submitAiFeedback(token: string, message: string) {
    return this.http.post<{ data: { ok: boolean; summary?: string; ticket?: SupportTicket } }>(
      `${this.base}/api/ai/feedback`,
      { data: { message } },
      { headers: this.auth(token) },
    );
  }

  aiListingDraft(token: string, message: string) {
    return this.http.post<{ data: AiJob; meta?: { draft?: Record<string, unknown>; summary?: string } }>(
      `${this.base}/api/shops/mine/ai/listing-draft`,
      { data: { message } },
      { headers: this.auth(token) },
    );
  }

  adminSetShopOpen(
    token: string,
    shopId: string,
    input: { mode: 'force_live' | 'extend' | 'reset_setup'; days?: number },
  ) {
    return this.http.put(
      `${this.base}/api/admin/shops/${shopId}/open`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminPeekShop(token: string, shopId: string, range: SalesRange = 'day') {
    return this.http.get<{ data: AdminPeek }>(`${this.base}/api/admin/shops/${shopId}/peek?range=${range}`, {
      headers: this.auth(token),
    });
  }

  adminSmsTemplates(token: string) {
    return this.http.get<ListResponse<SmsTemplate>>(`${this.base}/api/admin/sms/templates`, {
      headers: this.auth(token),
    });
  }

  adminSaveSmsTemplate(
    token: string,
    input: { documentId?: string; name: string; description?: string; message: string },
  ) {
    return this.http.post<{ data: SmsTemplate; meta: { syncedToProvider: boolean; hint: string } }>(
      `${this.base}/api/admin/sms/templates`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  adminDeleteSmsTemplate(token: string, id: string) {
    return this.http.delete(`${this.base}/api/admin/sms/templates/${id}`, { headers: this.auth(token) });
  }

  adminSendCampaign(
    token: string,
    input: {
      message?: string;
      templateId?: string;
      audience: 'all' | 'campus' | 'expiring';
      universityId?: string;
    },
  ) {
    return this.http.post<{ data: { recipients: number; sent: number; senderId: string } }>(
      `${this.base}/api/admin/sms/campaign`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  payWithPaystack(token: string, orderId: string, input: { email: string; callbackUrl?: string }) {
    return this.http.post<{
      data: Order;
      meta: {
        checkoutUrl: string;
        transactionRef: string;
        publicKey: string;
        itemTotal?: number;
        checkoutFee?: number;
        chargeTotal?: number;
        feePaidBy?: 'seller' | 'buyer';
      };
    }>(`${this.base}/api/orders/${orderId}/pay/paystack`, { data: input }, { headers: this.auth(token) });
  }

  verifyPaystack(token: string, orderId: string, transactionRef?: string) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/orders/${orderId}/verify/paystack`,
      { data: transactionRef ? { transactionRef } : {} },
      { headers: this.auth(token) },
    );
  }

  registerBuyer(input: {
    phone: string;
    password: string;
    name: string;
    email: string;
    university?: string;
  }) {
    return this.http.post<AuthResponse | BuyerVerifyPending>(`${this.base}/api/auth/buyer/register`, input);
  }

  loginBuyer(input: { phone?: string; email?: string; password: string }) {
    return this.http.post<AuthResponse>(`${this.base}/api/auth/buyer/login`, {
      phone: input.phone,
      email: input.email,
      password: input.password,
    });
  }

  verifyBuyerEmail(input: { email: string; code: string }) {
    return this.http.post<AuthResponse>(`${this.base}/api/auth/buyer/verify-email`, input);
  }

  resendBuyerVerifyEmail(email: string) {
    return this.http.post<{ data: { ok: boolean; message: string } }>(
      `${this.base}/api/auth/buyer/resend-verify-email`,
      { email },
    );
  }

  socialStatus() {
    return this.http.get<{ data: SocialStatus }>(`${this.base}/api/auth/social-status`);
  }

  socialConnectUrl(provider: 'google' | 'facebook', next = '/account') {
    const redirect = encodeURIComponent(`${window.location.origin}/auth/callback?next=${encodeURIComponent(next)}`);
    return `${this.base}/api/connect/${provider}?redirect=${redirect}`;
  }

  buyerMe(token: string) {
    return this.http.get<{ data: AuthUser }>(`${this.base}/api/auth/buyer/me`, {
      headers: this.auth(token),
    });
  }

  updateBuyerProfile(
    token: string,
    input: {
      displayName?: string;
      name?: string;
      phone?: string;
      university?: string;
      avatar?: number;
      deliveryRunnerOptIn?: boolean;
    },
  ) {
    return this.http.put<{ data: AuthUser }>(
      `${this.base}/api/auth/buyer/profile`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  deliveryJobs(token: string) {
    return this.http.get<ListResponse<Order>>(`${this.base}/api/delivery/jobs`, {
      headers: this.auth(token),
    });
  }

  deliveryMine(token: string) {
    return this.http.get<ListResponse<Order>>(`${this.base}/api/delivery/mine`, {
      headers: this.auth(token),
    });
  }

  deliveryWallet(token: string) {
    return this.http.get<{ data: RunnerWallet }>(`${this.base}/api/delivery/wallet`, {
      headers: this.auth(token),
    });
  }

  deliveryWithdraw(
    token: string,
    input: { bankName: string; accountName: string; accountNumber: string; amount?: number },
  ) {
    return this.http.post<{ data: RunnerWallet }>(
      `${this.base}/api/delivery/wallet/withdraw`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  claimDelivery(token: string, orderId: string) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/orders/${orderId}/runner/claim`,
      {},
      { headers: this.auth(token) },
    );
  }

  handoffToRunner(token: string, orderId: string, pickupCode: string) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/orders/${orderId}/runner/handoff`,
      { data: { pickupCode } },
      { headers: this.auth(token) },
    );
  }

  confirmDropoff(token: string, orderId: string, dropoffCode: string) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/orders/${orderId}/dropoff/confirm`,
      { data: { dropoffCode } },
      { headers: this.auth(token) },
    );
  }

  saveAddress(token: string, input: { label: string; line: string; area?: string; phone: string }) {
    return this.http.post<{ data: Address }>(
      `${this.base}/api/addresses`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  myAddresses(token: string) {
    return this.http.get<ListResponse<Address>>(`${this.base}/api/addresses`, { headers: this.auth(token) });
  }

  placeOrder(
    token: string,
    input: {
      product?: string;
      quantity?: number;
      items?: Array<{ product: string; quantity: number }>;
      fulfillment: 'pickup' | 'delivery';
      address?: string;
      note?: string;
      pay?: 'paystack' | 'cash';
      email?: string;
    },
  ) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/orders/place`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  cart(token: string) {
    return this.http.get<{ data: Cart }>(`${this.base}/api/cart`, { headers: this.auth(token) });
  }

  cartUpsert(token: string, input: { product: string; quantity: number; mode?: 'add' | 'set' }) {
    return this.http.put<{ data: Cart }>(
      `${this.base}/api/cart/items`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  cartRemove(token: string, itemId: string) {
    return this.http.delete<{ data: Cart }>(`${this.base}/api/cart/items/${itemId}`, {
      headers: this.auth(token),
    });
  }

  cartClear(token: string) {
    return this.http.delete<{ data: Cart }>(`${this.base}/api/cart`, { headers: this.auth(token) });
  }

  checkoutCart(
    token: string,
    input: {
      fulfillment: 'pickup' | 'delivery';
      address?: string;
      note?: string;
      pay: 'paystack' | 'cash';
      email?: string;
      callbackUrl?: string;
    },
  ) {
    return this.http.post<{
      data: Order[];
      meta?: {
        pay?: 'paystack' | 'cash';
        payments?: Array<{
          orderId: string;
          orderIds?: string[];
          checkoutUrl: string;
          transactionRef: string;
          checkoutFee: number;
          chargeTotal: number;
        }>;
      };
    }>(`${this.base}/api/cart/checkout`, { data: input }, { headers: this.auth(token) });
  }

  orderHistory(token: string) {
    return this.http.get<ListResponse<Order>>(`${this.base}/api/orders/history`, { headers: this.auth(token) });
  }

  orderMessages(token: string, orderId: string) {
    return this.http.get<{
      data: Array<{
        id: number | string;
        documentId: string;
        body: string;
        senderRole: string;
        createdAt: string;
      }>;
      meta?: { orderCode?: string; warning?: string };
    }>(`${this.base}/api/orders/${orderId}/messages`, { headers: this.auth(token) });
  }

  postOrderMessage(token: string, orderId: string, body: string) {
    return this.http.post<{
      data: { documentId: string; body: string; senderRole: string; createdAt: string };
    }>(`${this.base}/api/orders/${orderId}/messages`, { data: { body } }, { headers: this.auth(token) });
  }

  stallMessageInbox(token: string) {
    return this.http.get<{
      data: Array<{
        orderId: string;
        orderCode: string | null;
        buyerName?: string;
        lastBody: string | null;
        lastAt: string | null;
        senderRole: string | null;
      }>;
    }>(`${this.base}/api/stall/messages`, { headers: this.auth(token) });
  }

  askBode(message: string, token?: string | null) {
    const headers = token ? this.auth(token) : undefined;
    return this.http.post<{
      data: { reply: string; handoff?: string | null; jobId?: string; agent?: string };
    }>(`${this.base}/api/bode/ask`, { data: { message } }, headers ? { headers } : {});
  }

  rateOrder(token: string, input: { order: string; stars: number; comment: string }) {
    return this.http.post<{ data: Review }>(
      `${this.base}/api/reviews`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  reviews(shopId: string) {
    return this.http.get<ListResponse<Review>>(
      `${this.base}/api/reviews?filters[shop][documentId][$eq]=${shopId}`,
    );
  }

  stallPlans() {
    return this.http.get<{ data: StallPlans }>(`${this.base}/api/shops/plans`);
  }

  openShop(
    token: string,
    input: {
      name: string;
      spot: string;
      university: string;
      subscriptionPlan?: 'semester' | 'yearly' | 'monthly';
    },
  ) {
    return this.http.post<{
      data: Shop;
      meta?: { needsSubscriptionPay?: boolean; firstTermFree?: boolean; plan?: string; amountNaira?: number };
    }>(`${this.base}/api/shops`, { data: input }, { headers: this.auth(token) });
  }

  payShopSubscription(
    token: string,
    input: {
      plan: 'semester' | 'yearly' | 'monthly';
      method?: 'cash' | 'paystack';
      email?: string;
      callbackUrl?: string;
    },
  ) {
    return this.http.post<{
      data: Shop;
      meta: {
        method?: 'cash' | 'paystack';
        checkoutUrl?: string;
        transactionRef: string;
        publicKey?: string;
        amountNaira: number;
        plan: string;
        awaitingOjaApproval?: boolean;
      };
    }>(`${this.base}/api/shops/mine/subscription/pay`, { data: input }, { headers: this.auth(token) });
  }

  verifyShopSubscription(
    token: string,
    input?: { transactionRef?: string; plan?: 'semester' | 'yearly' | 'monthly' },
  ) {
    return this.http.post<{ data: Shop }>(
      `${this.base}/api/shops/mine/subscription/verify`,
      { data: input ?? {} },
      { headers: this.auth(token) },
    );
  }

  myShop(token: string, quiet = false) {
    return this.http.get<{ data: Shop | null }>(`${this.base}/api/shops/mine`, {
      headers: this.auth(token, quiet),
    });
  }

  stallWallet(token: string, quiet = false) {
    return this.http.get<{ data: StallWallet }>(`${this.base}/api/shops/mine/wallet`, {
      headers: this.auth(token, quiet),
    });
  }

  requestWalletWithdraw(token: string, input: { amount: number; note?: string }) {
    return this.http.post<{ data: StallWallet }>(
      `${this.base}/api/shops/mine/wallet/withdraw`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  releaseHeld(token: string) {
    return this.http.post<{ data: StallWallet }>(
      `${this.base}/api/shops/mine/wallet/release-held`,
      { data: {} },
      { headers: this.auth(token) },
    );
  }

  reportOrderIssue(token: string, orderId: string, input: { reason: string; note?: string }) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/orders/${orderId}/issue`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  resolveOrderIssue(token: string, orderId: string) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/orders/${orderId}/issue/resolve`,
      { data: {} },
      { headers: this.auth(token) },
    );
  }

  adminOrderIssues(token: string) {
    return this.http.get<{ data: Order[] }>(`${this.base}/api/admin/orders/issues`, {
      headers: this.auth(token),
    });
  }

  adminRefundOrder(token: string, orderId: string) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/admin/orders/${orderId}/refund`,
      { data: {} },
      { headers: this.auth(token) },
    );
  }

  adminResolveOrderIssue(token: string, orderId: string) {
    return this.http.post<{ data: Order }>(
      `${this.base}/api/admin/orders/${orderId}/resolve-issue`,
      { data: {} },
      { headers: this.auth(token) },
    );
  }

  setPlanReserve(token: string, keep: boolean) {
    return this.http.post<{ data: StallWallet }>(
      `${this.base}/api/shops/mine/wallet/plan-reserve`,
      { data: { keep } },
      { headers: this.auth(token) },
    );
  }

  payPlanFromWallet(token: string, plan?: 'semester' | 'yearly' | 'monthly') {
    return this.http.post<{ data: StallWallet; meta?: { amount?: number; plan?: string } }>(
      `${this.base}/api/shops/mine/wallet/pay-plan`,
      { data: plan ? { plan } : {} },
      { headers: this.auth(token) },
    );
  }

  adminWalletPayouts(token: string) {
    return this.http.get<{ data: AdminPayoutRequest[] }>(`${this.base}/api/admin/wallet/payouts`, {
      headers: this.auth(token),
    });
  }

  adminSettleWalletPayout(token: string, id: string, decision: 'paid' | 'cancelled') {
    return this.http.post(
      `${this.base}/api/admin/wallet/payouts/${id}/settle`,
      { data: { decision } },
      { headers: this.auth(token) },
    );
  }

  addProduct(
    token: string,
    input: {
      name: string;
      price: number;
      compareAtPrice?: number | null;
      category: string;
      description?: string;
      unit?: string;
      details?: { label: string; value: string }[];
      stock?: number | null;
      lowStockAt?: number | null;
      dailyQuantity?: number | null;
      readyInMinutes?: number | null;
      image?: number;
      gallery?: number[];
    },
  ) {
    return this.http.post(`${this.base}/api/products`, { data: input }, { headers: this.auth(token) });
  }

  updateProduct(
    token: string,
    productId: string,
    input: {
      name?: string;
      price?: number;
      compareAtPrice?: number | null;
      category?: string;
      description?: string;
      unit?: string;
      details?: { label: string; value: string }[];
      soldOut?: boolean;
      stock?: number | null;
      lowStockAt?: number | null;
      dailyQuantity?: number | null;
      readyInMinutes?: number | null;
      image?: number;
      gallery?: number[];
    },
  ) {
    return this.http.put(`${this.base}/api/products/${productId}`, { data: input }, { headers: this.auth(token) });
  }

  updateShopCover(token: string, shopId: string, cover: number) {
    return this.http.put<{ data: Shop }>(
      `${this.base}/api/shops/${shopId}`,
      { data: { cover } },
      { headers: this.auth(token) },
    );
  }

  updateShop(
    token: string,
    shopId: string,
    input: {
      name?: string;
      spot?: string;
      cover?: number;
      bankName?: string;
      bankCode?: string;
      accountName?: string;
      accountNumber?: string;
    },
  ) {
    return this.http.put<{ data: Shop }>(
      `${this.base}/api/shops/${shopId}`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  syncMyShopPaystack(token: string) {
    return this.http.post<{ data: Shop }>(
      `${this.base}/api/shops/mine/paystack`,
      {},
      { headers: this.auth(token) },
    );
  }

  verifyShopKyc(token: string, bvn: string) {
    return this.http.post<{ data: Shop; meta?: { verified?: boolean; alreadyVerified?: boolean } }>(
      `${this.base}/api/shops/mine/kyc`,
      { data: { bvn } },
      { headers: this.auth(token) },
    );
  }

  goLiveMyShop(token: string) {
    return this.http.post<{ data: Shop; meta?: { detail?: string } }>(
      `${this.base}/api/shops/mine/go-live`,
      {},
      { headers: this.auth(token) },
    );
  }

  resetMyShopSetup(token: string) {
    return this.http.post<{ data: Shop; meta?: { detail?: string } }>(
      `${this.base}/api/shops/mine/reset-setup`,
      {},
      { headers: this.auth(token) },
    );
  }

  myNotifications(token: string, quiet = false) {
    return this.http.get<{ data: AdminNotification[]; meta?: { unread?: number } }>(
      `${this.base}/api/shops/mine/notifications`,
      { headers: this.auth(token, quiet) },
    );
  }

  markNotificationsRead(token: string, id?: string) {
    return this.http.post<{ data: { marked: number } }>(
      `${this.base}/api/shops/mine/notifications/read`,
      { data: id ? { id } : {} },
      { headers: this.auth(token) },
    );
  }

  deleteProduct(token: string, productId: string) {
    return this.http.delete<{ data: { ok: boolean } }>(`${this.base}/api/products/${productId}`, {
      headers: this.auth(token),
    });
  }

  upload(token: string, file: File) {
    const body = new FormData();
    body.append('files', file);
    return this.http.post<MediaAsset[]>(`${this.base}/api/upload`, body, { headers: this.auth(token) });
  }

  /** Stall uploads land in Media Library → Stalls → {this shop}. */
  uploadShopMedia(token: string, file: File) {
    const body = new FormData();
    body.append('files', file);
    return this.http.post<MediaAsset[]>(`${this.base}/api/shops/mine/upload`, body, {
      headers: this.auth(token),
    });
  }

  orders(token: string, quiet = false) {
    return this.http.get<ListResponse<Order>>(`${this.base}/api/orders`, { headers: this.auth(token, quiet) });
  }

  summary(token: string, range: SalesRange, quiet = false) {
    return this.http.get<{ data: SalesBook }>(`${this.base}/api/orders/summary?range=${range}`, {
      headers: this.auth(token, quiet),
    });
  }

  recordSale(
    token: string,
    input: {
      buyerName: string;
      amount?: number;
      quantity?: number;
      product?: string;
      paymentMethod?: 'cash' | 'transfer';
      receipt?: number;
    },
  ) {
    return this.http.post<{ data: Order }>(`${this.base}/api/orders`, { data: input }, { headers: this.auth(token) });
  }

  getOrder(token: string, documentId: string) {
    return this.http.get<{ data: Order }>(`${this.base}/api/orders/${documentId}`, {
      headers: this.auth(token),
    });
  }

  settleOrder(
    token: string,
    documentId: string,
    input: {
      status?: Order['status'];
      fulfillmentStatus?: Order['fulfillmentStatus'];
      paymentMethod?: 'cash' | 'transfer';
      pickupCode?: string;
    },
  ) {
    return this.http.put<{ data: Order }>(
      `${this.base}/api/orders/${documentId}`,
      { data: input },
      { headers: this.auth(token) },
    );
  }

  private auth(token: string, quiet = false) {
    const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
    if (quiet) headers['X-Skip-Loading'] = '1';
    return new HttpHeaders(headers);
  }

  private publicOpts(quiet = false) {
    return quiet ? { headers: new HttpHeaders({ 'X-Skip-Loading': '1' }) } : {};
  }
}
