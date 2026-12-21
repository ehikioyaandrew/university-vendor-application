import { MediaAsset } from './media';

export interface University {
  documentId: string;
  name: string;
  slug: string;
  /** Human-readable exact place, e.g. Ilishan-Remo, Ogun State. */
  location?: string | null;
  /** ISO 3166-1 alpha-2 — NG today; set per campus for Africa+. */
  countryCode?: string | null;
  /** ISO 4217 — NGN today. */
  currency?: string | null;
  timezone?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  /** Campus photo used in onboarding / auth emails when set. */
  cover?: MediaAsset | null;
}

export interface CampusRequest {
  documentId: string;
  schoolName: string;
  cityOrState?: string | null;
  email: string;
  intent: 'buy' | 'sell' | 'both';
  status: 'open' | 'contacted' | 'onboarded' | 'dismissed';
  note?: string | null;
  createdAt?: string;
}

export interface Shop {
  documentId: string;
  name: string;
  slug?: string;
  spot: string;
  opensAt?: string | null;
  createdAt?: string;
  status?: 'pending' | 'live' | 'suspended' | null;
  subscriptionPlan?: 'free' | 'monthly' | 'yearly' | 'semester' | null;
  subscriptionStatus?: 'active' | 'grace' | 'expired' | 'waived' | null;
  subscriptionEndsAt?: string | null;
  subscriptionPayRef?: string | null;
  bankName?: string | null;
  bankCode?: string | null;
  accountName?: string | null;
  accountNumber?: string | null;
  paystackSubaccountCode?: string | null;
  kycStatus?: 'none' | 'verified' | 'failed' | null;
  kycVerifiedAt?: string | null;
  kycBvnLast4?: string | null;
  kycAccountMatched?: boolean | null;
  firstTermFree?: boolean;
  cover?: MediaAsset | null;
  university?: University | null;
  products?: Product[];
}

export interface AdminOverview {
  range: SalesRange;
  label: string;
  span: string;
  shops: number;
  live: number;
  opening: number;
  pending: number;
  suspended: number;
  expiring: number;
  made: number;
  cash: number;
  transfer: number;
  unmarked: number;
  owing: number;
  salesCount: number;
}

export interface ShopMoneyRow {
  documentId: string;
  name: string;
  spot: string;
  campus: string;
  ownerPhone: string;
  ownerName: string;
  status: string;
  shelf: string;
  createdAt?: string | null;
  opensAt: string | null;
  subscriptionPlan: string;
  subscriptionStatus: string;
  subscriptionEndsAt: string | null;
  made: number;
  cash: number;
  transfer: number;
  unmarked: number;
  owing: number;
  salesCount: number;
  lastSaleAt: string | null;
  bankName?: string;
  accountNumber?: string;
  paystackSubaccountCode?: string;
  paystackReady?: boolean;
}

export interface AdminSettings {
  paymentProvider?: 'paystack' | string;
  paystackEnabled?: boolean;
  paystackMode?: 'test' | 'live';
  paystackPublicKey?: string;
  paystackWebhookHint?: string;
  hasPaystackSecretKey?: boolean;
  vendorKycRequired?: boolean;
  preferredCheckout?: 'paystack' | 'cash';
  ojaFeePercent: number;
  buyerFeeEnabled: boolean;
  buyerFeeFlatNaira: number;
  buyerFeePercent: number;
  buyerFeeCapNaira: number;
  buyerFeeMinNetNaira?: number;
  deliveryFeeNaira?: number;
  deliveryMinCartNaira?: number;
  ojaDeliveryCutPercent?: number;
  vendorMinWithdrawNaira?: number;
  runnerMinWithdrawNaira?: number;
  monthlyPlanNaira: number;
  semesterPlanNaira?: number;
  yearlyPlanNaira: number;
  /** SMS provider (messaging only, not payments). */
  smsMode: 'sandbox' | 'live';
  hasSmsKey: boolean;
  smsEnabled: boolean;
  smsSenderId: string;
  whatsappEnabled: boolean;
  whatsappPhoneNumberId: string;
  whatsappBusinessAccountId: string;
  whatsappVerifyToken: string;
  whatsappOrderTemplate: string;
  whatsappTemplateLanguage: string;
  whatsappWebhookHint: string;
  hasWhatsappToken: boolean;
}

export interface StallPlanOption {
  id: 'semester' | 'yearly' | 'monthly';
  label: string;
  amountNaira: number;
  blurb: string;
}

export interface StallPlans {
  currency: string;
  plans: StallPlanOption[];
}

export interface AdminNotification {
  documentId: string;
  channel: string;
  kind: string;
  title: string;
  body: string;
  status: string;
  sentAt?: string | null;
  readAt?: string | null;
  adminReadAt?: string | null;
  shop?: Shop | null;
  createdAt?: string;
}

export interface AiAgent {
  id: string;
  name: string;
  title: string;
  reportsTo: string;
  color: string;
  emoji: string;
  jobs: string[];
  blurb: string;
}

export interface AiJob {
  documentId: string;
  code?: string;
  jobType: string;
  agentId: string;
  status: string;
  title?: string;
  input: string;
  summary?: string;
  output?: Record<string, unknown>;
  escalateToOwner?: boolean;
  escalateReason?: string;
  channel?: string;
  createdAt?: string;
  shop?: Shop | null;
}

export interface WaChatThread {
  waFrom: string;
  contactName: string;
  preview: string;
  lastAt: string;
  messageCount: number;
  failed: boolean;
}

export interface WaChatMessage {
  id: string;
  direction: 'inbound' | 'outbound';
  body: string;
  at: string;
  status?: string;
  contactName?: string;
  waMessageId?: string;
  source: 'bode' | 'ops' | 'customer';
}

export interface SupportTicket {
  documentId: string;
  code: string;
  title: string;
  body: string;
  audience?: string;
  category?: string;
  area?: string;
  priority?: string;
  status: string;
  proposedFix?: Record<string, unknown> | null;
  assignedAgent?: string;
  reporterName?: string;
  reporterRole?: string;
  ownerNote?: string;
  createdAt?: string;
  shop?: Shop | null;
}

export interface AiCrew {
  boss: string;
  owner: string;
  llmEnabled: boolean;
  autoMode?: boolean;
  agents: AiAgent[];
  openEscalations: AiJob[];
  recentJobs: AiJob[];
  tickets?: SupportTicket[];
  awaitingApproval?: SupportTicket[];
  praise?: SupportTicket[];
  improvements?: SupportTicket[];
}

export interface FeeLedgerRow {
  documentId: string;
  at: string;
  shopName: string;
  item: string;
  buyerName: string;
  amount: number;
  platformFee: number;
  gatewayCost: number;
  ojaNet: number;
  paymentRef: string;
}

export interface FeeLedger {
  range: SalesRange;
  label: string;
  span: string;
  feePercent: number;
  volume: number;
  platformFee: number;
  gatewayCost: number;
  ojaNet: number;
  salesCount: number;
  allInFee: boolean;
  gatewayFeePercent: number;
  gatewayFeeCap: number;
  note: string;
  rows: FeeLedgerRow[];
}

export interface AuditLogRow {
  documentId: string;
  action: string;
  detail?: string;
  actorEmail?: string;
  actorName?: string;
  shopName?: string;
  createdAt?: string;
}

export interface SmsTemplate {
  documentId: string;
  name: string;
  description?: string;
  message: string;
  /** SMS provider template id (DB column keeps its historical name). */
  squadTemplateId?: string | null;
}

export interface AdminPeek {
  shop: Shop & {
    shelf: string;
    ownerPhone: string;
    ownerName: string;
    bankName?: string;
    accountNumber?: string;
    paystackSubaccountCode?: string;
  };
  book: SalesBook;
  recentOrders: Order[];
  readOnly: true;
}

export interface Category {
  documentId: string;
  name: string;
  slug: string;
  blurb?: string | null;
  image?: MediaAsset | null;
}

export interface HomepageSlide {
  documentId: string;
  title: string;
  subtitle?: string | null;
  image?: MediaAsset | null;
  imageUrl?: string | null;
  ctaLabel?: string | null;
  ctaHref?: string | null;
  sortOrder?: number | null;
  active?: boolean | null;
  managedByAda?: boolean | null;
}

export interface ProductDetail {
  label: string;
  value: string;
}

export interface ProductRating {
  average: number;
  count: number;
}

export interface Product {
  documentId: string;
  name: string;
  price: number;
  compareAtPrice?: number | null;
  soldOut: boolean;
  stock?: number | null;
  lowStockAt?: number | null;
  dailyQuantity?: number | null;
  dailySold?: number | null;
  dailySoldOn?: string | null;
  dailyLeft?: number | null;
  readyInMinutes?: number | null;
  description?: string | null;
  unit?: string | null;
  details?: ProductDetail[] | null;
  image?: MediaAsset | null;
  gallery?: MediaAsset[] | null;
  category?: Category | null;
  shop?: Shop | null;
  rating?: ProductRating | null;
  related?: Product[];
}

export interface OrderItem {
  documentId: string;
  name: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  product?: Product | null;
}

export interface CartLine {
  documentId: string;
  quantity: number;
  lineTotal: number;
  product?: Product | null;
}

export interface Cart {
  items: CartLine[];
  subtotal: number;
  count: number;
  checkoutFee?: number;
  ojaFee?: number;
  paystackFee?: number;
  total?: number;
  buyerFeeEnabled?: boolean;
  buyerFeeFlatNaira?: number;
  stallOrders?: number;
  preferredCheckout?: 'paystack' | 'cash';
  feeModel?: string;
  ojaFeePercent?: number;
  paystackSharePercent?: number;
  campusFeePercent?: number;
  deliveryFeeNaira?: number;
  deliveryMinCartNaira?: number;
}

export interface WalletEntryRow {
  documentId: string;
  direction: 'credit' | 'debit';
  /** 'squad_sale' is old rows only — new online sales are 'paystack_sale'. */
  reason: 'paystack_sale' | 'squad_sale' | 'plan_charge' | 'payout' | 'adjustment' | 'ai_pack';
  amount: number;
  status: 'posted' | 'pending' | 'cancelled';
  ref?: string | null;
  note?: string | null;
  createdAt?: string;
  orderCode?: string | null;
  settlement?: 'held' | 'auto' | null;
}

export interface StallWallet {
  balance: number;
  available: number;
  reservedForPlan: number;
  keepPlanReserve?: boolean;
  nextPlanNaira?: number;
  pendingPayouts: number;
  credits: number;
  settledSales?: number;
  minWithdrawNaira?: number;
  canWithdraw?: boolean;
  bankReady: boolean;
  bankName?: string | null;
  accountName?: string | null;
  accountNumber?: string | null;
  subscriptionPlan?: string | null;
  subscriptionStatus?: string | null;
  entries: WalletEntryRow[];
}

export interface AdminPayoutRequest {
  documentId: string;
  amount: number;
  note?: string | null;
  createdAt?: string;
  shop?: {
    documentId: string;
    name: string;
    bankName?: string | null;
    accountName?: string | null;
    accountNumber?: string | null;
  } | null;
}

export interface Address {
  documentId: string;
  label: string;
  line: string;
  area?: string;
  phone: string;
}

export interface Order {
  documentId: string;
  code?: string | null;
  buyerName: string;
  amount: number;
  quantity?: number;
  status: 'owed' | 'paid' | 'collected' | 'cancelled';
  fulfillmentStatus?:
    | 'placed'
    | 'accepted'
    | 'preparing'
    | 'ready'
    | 'out_for_delivery'
    | 'delivered'
    | 'collected'
    | 'cancelled'
    | null;
  /** 'squad' is old rows only — treat like 'paystack' (paid online). */
  paymentMethod?: 'cash' | 'transfer' | 'paystack' | 'squad' | null;
  paymentRef?: string | null;
  paymentCheckoutUrl?: string | null;
  /** Legacy columns — older online orders stored their ref/link here. */
  squadRef?: string | null;
  squadCheckoutUrl?: string | null;
  platformFee?: number | null;
  feePaidBy?: 'seller' | 'buyer' | null;
  buyerEmail?: string | null;
  buyerAvatar?: MediaAsset | null;
  paidAt?: string | null;
  createdAt?: string;
  fulfillment?: 'pickup' | 'delivery';
  note?: string;
  receipt?: MediaAsset | null;
  product?: Product | null;
  items?: OrderItem[] | null;
  shop?: Shop | null;
  address?: Address | null;
  pickupCode?: string | null;
  hasPickupCode?: boolean;
  dropoffCode?: string | null;
  hasDropoffCode?: boolean;
  deliveryFee?: number | null;
  runner?: { id?: number; displayName?: string | null; username?: string | null } | null;
  runnerClaimedAt?: string | null;
  handedToRunnerAt?: string | null;
  deliveredAt?: string | null;
  issueStatus?: 'none' | 'open' | 'resolved' | 'refunded' | null;
  issueReason?: string | null;
  issueNote?: string | null;
  issueReportedAt?: string | null;
}

/** Payment ref for an order — falls back to the legacy squadRef column on older rows. */
export function orderPayRef(order?: Pick<Order, 'paymentRef' | 'squadRef'> | null) {
  return order?.paymentRef || order?.squadRef || '';
}

/** Hosted checkout link for an order — falls back to the legacy squadCheckoutUrl column. */
export function orderCheckoutUrl(order?: Pick<Order, 'paymentCheckoutUrl' | 'squadCheckoutUrl'> | null) {
  return order?.paymentCheckoutUrl || order?.squadCheckoutUrl || '';
}

/** Where Paystack sends the buyer after paying; the API adds `?paid=<order>` and My orders auto-verifies. */
export function paidCallbackUrl() {
  return `${window.location.origin}/orders`;
}

/** True for Paystack orders and old rows stored as 'squad'. */
export function paidOnline(method?: string | null) {
  return method === 'paystack' || method === 'squad';
}

export type SalesRange = 'day' | 'week' | 'month';

export interface SaleLine {
  at: string;
  buyerName: string;
  item: string;
  quantity: number;
  amount: number;
  platformFee?: number;
  feePaidBy?: 'seller' | 'buyer' | null;
  sellerNet?: number;
  paymentMethod: 'cash' | 'transfer' | 'paystack' | null;
  status: string;
}

export interface SoldItem {
  name: string;
  quantity: number;
  amount: number;
}

export interface SalesBook {
  range: SalesRange;
  label: string;
  span: string;
  from: string;
  asOf: string;
  made: number;
  cash: number;
  transfer: number;
  /** Paid online (Paystack, plus old Squad rows) */
  online?: number;
  /** Oja cut on online sales in this period */
  onlineFee?: number;
  /** What the stall should expect after Oja’s online fee */
  onlineNet?: number;
  ojaFeePercent?: number;
  unmarked: number;
  owing: number;
  salesCount: number;
  items: SoldItem[];
  sales: SaleLine[];
}

export interface Review {
  documentId: string;
  stars: number;
  comment: string;
  shop?: Shop | null;
}

export interface HomepageReview {
  documentId: string;
  stars: number;
  comment: string;
  shopId: string;
  shopName: string;
  campus?: string;
  author?: string;
}

export interface HomepageStall {
  documentId: string;
  name: string;
  spot: string;
  opensAt?: string | null;
  cover?: MediaAsset | null;
  university?: University | null;
  productCount?: number;
}

export interface HomepageShelf {
  stalls: HomepageStall[];
  center: boolean;
  reviews: HomepageReview[];
  curatedAt?: string | null;
  agent?: string;
  summary?: string;
}

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  phone?: string | null;
  contactEmail?: string | null;
  displayName?: string | null;
  provider?: string | null;
  confirmed?: boolean;
  profileComplete?: boolean;
  deliveryRunnerOptIn?: boolean;
  avatar?: MediaAsset | null;
  university?: Pick<University, 'documentId' | 'name' | 'slug' | 'location' | 'latitude' | 'longitude'> | null;
  role?: { type?: string; name?: string } | string;
}

export interface RunnerWallet {
  balance: number;
  available: number;
  held: number;
  pendingPayouts: number;
  credits: number;
  minWithdrawNaira?: number;
  canWithdraw?: boolean;
  entries: Array<{
    documentId: string;
    direction: string;
    reason: string;
    amount: number;
    status: string;
    ref?: string | null;
    note?: string | null;
    createdAt?: string;
    orderCode?: string | null;
    settlement?: string;
  }>;
}

export interface BuyerVerifyPending {
  needsEmailVerification: true;
  email: string;
  message?: string;
  user?: AuthUser;
}

export interface SocialStatus {
  google: boolean;
  facebook: boolean;
  connectBase: string;
}

export interface AuthResponse {
  jwt: string;
  user: AuthUser;
}

export interface ListResponse<T> {
  data: T[];
  meta?: { unread?: number; count?: number; [key: string]: unknown };
}
