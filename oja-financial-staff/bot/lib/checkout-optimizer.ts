import {
  estimateFeeKobo,
  formatNgn,
  type FeeBreakdown,
  type PaystackChannel,
} from './paystack-fees';

export type CartLine = {
  sellerName: string;
  /** Paystack subaccount code, e.g. ACCT_xxx */
  subaccountCode: string;
  /** Listed line total in kobo — vendor receives this in full */
  amountKobo: number;
};

export type BearerType = 'account' | 'all' | 'all-proportional' | 'subaccount';

/**
 * student (default): 5% of cart, capped at ₦500 — audience is campus buyers.
 * percent: uncapped % (avoid for students; was rejected at 10%).
 * flat: fixed Oja Fee in kobo (e.g. 40000 = ₦400).
 */
export type OjaFeePolicy = 'student' | 'percent' | 'flat';

export type QuoteCheckoutInput = {
  cart: CartLine[];
  feePolicy?: OjaFeePolicy;
  /** Used when feePolicy is percent (or override). Ignored for student/flat defaults. */
  ojaCommissionPercent?: number;
  /** Used when feePolicy is flat. Kobo. */
  ojaFlatFeeKobo?: number;
  /** Who bears Paystack fees. Always prefer account — Oja eats Paystack from Oja Fee. */
  bearerType?: BearerType;
  channel?: PaystackChannel;
  currency?: 'NGN';
  customerEmail?: string;
};

export type SplitShare = {
  party: 'oja' | 'seller' | 'paystack';
  label: string;
  subaccountCode?: string;
  amountKobo: number;
  amountDisplay: string;
  sharePercent?: number;
};

export type CheckoutQuote = {
  recommendation: 'single_multi_split_vendor_full';
  model: 'vendor_full';
  audience: 'students';
  feePolicy: OjaFeePolicy;
  currency: 'NGN';
  cartSubtotalKobo: number;
  cartSubtotalDisplay: string;
  /** Buyer charge = cart + Oja Fee (Paystack NOT added for the buyer). */
  chargeAmountKobo: number;
  chargeAmountDisplay: string;
  ojaFeeKobo: number;
  ojaFeeDisplay: string;
  ojaFeeLabel: string;
  /** True when Oja Fee was raised above the policy amount so net ≥ ₦100. */
  ojaFeeLiftedForPaystack: boolean;
  baseOjaFeeKobo: number;
  /** Oja Fee after Paystack (what Oja keeps) — always ≥ ₦100. */
  ojaNetKobo: number;
  ojaNetDisplay: string;
  paystackFee: FeeBreakdown;
  paystackFeeDisplay: string;
  sellerPayouts: SplitShare[];
  split: SplitShare[];
  paystackSplit: {
    type: 'flat';
    bearer_type: BearerType;
    subaccounts: Array<{ subaccount: string; share: number }>;
  };
  initializeHint: {
    email: string;
    amount: number;
    currency: 'NGN';
    split: CheckoutQuote['paystackSplit'];
  };
  display: {
    headline: string;
    lines: string[];
    whyBestForOjaAndPaystack: string[];
  };
};

/** Student default: 5% capped at ₦500 — may lift so Oja net never hits ₦0. */
export const STUDENT_FEE_PERCENT = 5;
export const STUDENT_FEE_CAP_KOBO = 50_000; // ₦500
export const STUDENT_FLAT_DEFAULT_KOBO = 40_000; // ₦400 optional flat
/** Minimum Oja keeps after Paystack (never allow ₦0 net). */
export const MIN_OJA_NET_KOBO = 10_000; // ₦100

function groupCartBySubaccount(cart: CartLine[]): CartLine[] {
  const map = new Map<string, CartLine>();
  for (const line of cart) {
    const key = line.subaccountCode.trim();
    const prev = map.get(key);
    if (prev) {
      prev.amountKobo += line.amountKobo;
    } else {
      map.set(key, { ...line, subaccountCode: key });
    }
  }
  return [...map.values()].filter((l) => l.amountKobo > 0);
}

export function computeOjaFeeKobo(
  cartSubtotalKobo: number,
  policy: OjaFeePolicy,
  opts?: { percent?: number; flatKobo?: number },
): { feeKobo: number; label: string } {
  if (policy === 'flat') {
    const feeKobo = Math.max(
      0,
      Math.round(opts?.flatKobo ?? STUDENT_FLAT_DEFAULT_KOBO),
    );
    return { feeKobo, label: `Oja Fee (flat ${formatNgn(feeKobo)})` };
  }
  if (policy === 'percent') {
    const pct = clamp(opts?.percent ?? STUDENT_FEE_PERCENT, 0, 100);
    const feeKobo = Math.round((cartSubtotalKobo * pct) / 100);
    return { feeKobo, label: `Oja Fee (${pct}%)` };
  }
  // student
  const raw = Math.round((cartSubtotalKobo * STUDENT_FEE_PERCENT) / 100);
  const feeKobo = Math.min(raw, STUDENT_FEE_CAP_KOBO);
  const capped = raw > STUDENT_FEE_CAP_KOBO;
  return {
    feeKobo,
    label: capped ? `Oja Fee (5% capped at ₦500)` : `Oja Fee (5%)`,
  };
}

/**
 * Lift Oja Fee until Oja net (fee − Paystack) ≥ MIN_OJA_NET_KOBO.
 * Charge grows with the fee, so Paystack is recomputed each step.
 */
export function ensureOjaNetFloor(
  cartSubtotalKobo: number,
  baseFeeKobo: number,
  channel: PaystackChannel = 'local',
  minNetKobo: number = MIN_OJA_NET_KOBO,
): {
  feeKobo: number;
  paystackFee: FeeBreakdown;
  ojaNetKobo: number;
  lifted: boolean;
} {
  let feeKobo = Math.max(0, Math.round(baseFeeKobo));
  let paystackFee = estimateFeeKobo(cartSubtotalKobo + feeKobo, channel);
  let ojaNetKobo = feeKobo - paystackFee.feeKobo;
  const liftedFrom = feeKobo;

  for (let i = 0; i < 12 && ojaNetKobo < minNetKobo; i++) {
    const shortfall = minNetKobo - ojaNetKobo;
    feeKobo += shortfall;
    paystackFee = estimateFeeKobo(cartSubtotalKobo + feeKobo, channel);
    ojaNetKobo = feeKobo - paystackFee.feeKobo;
  }

  // Final guard (rounding)
  if (ojaNetKobo < minNetKobo) {
    feeKobo += minNetKobo - ojaNetKobo;
    paystackFee = estimateFeeKobo(cartSubtotalKobo + feeKobo, channel);
    ojaNetKobo = feeKobo - paystackFee.feeKobo;
  }

  return {
    feeKobo,
    paystackFee,
    ojaNetKobo,
    lifted: feeKobo > liftedFrom,
  };
}

/**
 * Vendor-full + student-friendly Oja Fee.
 * Buyer pays cart + Oja Fee. Vendors get 100% of listed amounts.
 * Paystack is NOT part of Oja Fee; Oja absorbs it from the fee (bearer=account).
 * Oja Fee auto-lifts when needed so Oja net never hits ₦0 (floor ₦100).
 */
export function quoteCheckout(input: QuoteCheckoutInput): CheckoutQuote {
  const cart = groupCartBySubaccount(input.cart ?? []);
  const feePolicy = input.feePolicy ?? 'student';
  const bearerType = input.bearerType ?? 'account';
  const channel = input.channel ?? 'local';
  const currency = input.currency ?? 'NGN';

  const cartSubtotalKobo = cart.reduce(
    (s, l) => s + Math.round(l.amountKobo),
    0,
  );
  if (cartSubtotalKobo <= 0 || cart.length === 0) {
    throw new Error('Cart is empty or has no positive amounts.');
  }

  const base = computeOjaFeeKobo(cartSubtotalKobo, feePolicy, {
    percent: input.ojaCommissionPercent,
    flatKobo: input.ojaFlatFeeKobo,
  });

  const floored = ensureOjaNetFloor(
    cartSubtotalKobo,
    base.feeKobo,
    channel,
    MIN_OJA_NET_KOBO,
  );

  const ojaFeeKobo = floored.feeKobo;
  const paystackFee = floored.paystackFee;
  const ojaNetKobo = floored.ojaNetKobo;
  const ojaFeeLiftedForPaystack = floored.lifted;
  const chargeAmountKobo = cartSubtotalKobo + ojaFeeKobo;

  const ojaFeeLabel = ojaFeeLiftedForPaystack
    ? `${base.label} → lifted to cover Paystack + ₦100 min net`
    : base.label;

  // Vendor-full: each seller gets their full listed amount.
  const sellerPayouts: SplitShare[] = cart.map((line) => {
    const amount = Math.round(line.amountKobo);
    return {
      party: 'seller' as const,
      label: line.sellerName,
      subaccountCode: line.subaccountCode,
      amountKobo: amount,
      amountDisplay: formatNgn(amount),
      sharePercent: cartSubtotalKobo
        ? Math.round((amount / cartSubtotalKobo) * 1000) / 10
        : 0,
    };
  });

  const subaccounts = sellerPayouts.map((p) => ({
    subaccount: p.subaccountCode!,
    share: p.amountKobo,
  }));

  const ojaRow: SplitShare = {
    party: 'oja',
    label: `${ojaFeeLabel} → net after Paystack`,
    amountKobo: ojaNetKobo,
    amountDisplay: formatNgn(ojaNetKobo),
  };

  const feeRow: SplitShare = {
    party: 'paystack',
    label: 'Paystack fee (from Oja Fee, not added for buyer)',
    amountKobo: paystackFee.feeKobo,
    amountDisplay: formatNgn(paystackFee.feeKobo),
  };

  const whyBestForOjaAndPaystack = [
    'Vendor-full: sellers receive 100% of listed prices — builds trust on campus.',
    'Oja Fee is platform commission only — Paystack is not bundled into that line.',
    'Buyer is not charged Paystack separately; Oja absorbs gateway cost from Oja Fee.',
    feePolicy === 'student'
      ? 'Student fee policy: 5% capped at ₦500, then auto-lift if Paystack would wipe Oja net.'
      : `Fee policy: ${feePolicy}.`,
    ojaFeeLiftedForPaystack
      ? `Oja Fee lifted from ${formatNgn(base.feeKobo)} → ${formatNgn(ojaFeeKobo)} so Oja net ≥ ₦100 (never ₦0).`
      : 'Oja net stays ≥ ₦100 without lifting the student fee.',
    'One Paystack charge + flat multi-split — one gateway fee, clean settlement.',
    'bearer_type=account: Paystack deducts from Oja main; vendor subaccounts stay whole.',
  ];

  const paystackSplit = {
    type: 'flat' as const,
    bearer_type: bearerType,
    subaccounts,
  };

  const email = input.customerEmail?.trim() || 'student@oja.market';

  return {
    recommendation: 'single_multi_split_vendor_full',
    model: 'vendor_full',
    audience: 'students',
    feePolicy,
    currency,
    cartSubtotalKobo,
    cartSubtotalDisplay: formatNgn(cartSubtotalKobo),
    chargeAmountKobo,
    chargeAmountDisplay: formatNgn(chargeAmountKobo),
    ojaFeeKobo,
    ojaFeeDisplay: formatNgn(ojaFeeKobo),
    ojaFeeLabel,
    ojaFeeLiftedForPaystack,
    baseOjaFeeKobo: base.feeKobo,
    ojaNetKobo,
    ojaNetDisplay: formatNgn(ojaNetKobo),
    paystackFee,
    paystackFeeDisplay: formatNgn(paystackFee.feeKobo),
    sellerPayouts,
    split: [...sellerPayouts, ojaRow, feeRow],
    paystackSplit,
    initializeHint: {
      email,
      amount: chargeAmountKobo,
      currency,
      split: paystackSplit,
    },
    display: {
      headline: `Buyer pays ${formatNgn(chargeAmountKobo)} · Vendor(s) whole · Oja net ${formatNgn(ojaNetKobo)}`,
      lines: [
        `Cart (vendor total): ${formatNgn(cartSubtotalKobo)}`,
        `${ojaFeeLabel}: ${formatNgn(ojaFeeKobo)}`,
        ...(ojaFeeLiftedForPaystack
          ? [
              `(policy fee was ${formatNgn(base.feeKobo)}; lifted so Oja never nets ₦0)`,
            ]
          : []),
        `Buyer charge: ${formatNgn(chargeAmountKobo)}`,
        ...sellerPayouts.map(
          (s) => `Vendor ${s.label}: ${s.amountDisplay} (full)`,
        ),
        `Paystack: ${formatNgn(paystackFee.feeKobo)} (from Oja Fee)`,
        `Oja net: ${formatNgn(ojaNetKobo)} (min ₦100)`,
      ],
      whyBestForOjaAndPaystack,
    },
  };
}

function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}
