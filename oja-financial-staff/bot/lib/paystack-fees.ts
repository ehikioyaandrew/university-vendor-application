/** Paystack Nigeria local pricing helpers. Amounts are in kobo (NGN * 100). */

export type PaystackChannel = 'local' | 'international';

export type FeeBreakdown = {
  amountKobo: number;
  feeKobo: number;
  netKobo: number;
  flatFeeApplied: boolean;
  capped: boolean;
  channel: PaystackChannel;
};

const LOCAL_RATE = 0.015;
const LOCAL_FLAT_KOBO = 10_000; // ₦100
const LOCAL_FLAT_WAIVE_BELOW_KOBO = 250_000; // ₦2,500
const LOCAL_FEE_CAP_KOBO = 200_000; // ₦2,000
const INTL_RATE = 0.039;
const INTL_FLAT_KOBO = 10_000;

/** Local card/bank/USSD fee for a charge amount (kobo). */
export function estimateLocalFeeKobo(amountKobo: number): FeeBreakdown {
  const amount = Math.max(0, Math.round(amountKobo));
  const flatFeeApplied = amount >= LOCAL_FLAT_WAIVE_BELOW_KOBO;
  const uncapped =
    Math.round(amount * LOCAL_RATE) + (flatFeeApplied ? LOCAL_FLAT_KOBO : 0);
  const capped = uncapped > LOCAL_FEE_CAP_KOBO;
  const feeKobo = Math.min(uncapped, LOCAL_FEE_CAP_KOBO);
  return {
    amountKobo: amount,
    feeKobo,
    netKobo: Math.max(0, amount - feeKobo),
    flatFeeApplied,
    capped,
    channel: 'local',
  };
}

/** International card fee for a charge amount (kobo). */
export function estimateInternationalFeeKobo(amountKobo: number): FeeBreakdown {
  const amount = Math.max(0, Math.round(amountKobo));
  const feeKobo = Math.round(amount * INTL_RATE) + INTL_FLAT_KOBO;
  return {
    amountKobo: amount,
    feeKobo,
    netKobo: Math.max(0, amount - feeKobo),
    flatFeeApplied: true,
    capped: false,
    channel: 'international',
  };
}

export function estimateFeeKobo(
  amountKobo: number,
  channel: PaystackChannel = 'local',
): FeeBreakdown {
  return channel === 'international'
    ? estimateInternationalFeeKobo(amountKobo)
    : estimateLocalFeeKobo(amountKobo);
}

/**
 * Gross-up so settlement after Paystack local fees ≈ desiredNetKobo.
 * Iterates because Paystack also fees the uplifted amount.
 */
export function grossUpForLocalNet(desiredNetKobo: number): FeeBreakdown {
  const desired = Math.max(0, Math.round(desiredNetKobo));
  let charge = desired;
  for (let i = 0; i < 8; i++) {
    const fee = estimateLocalFeeKobo(charge).feeKobo;
    const next = desired + fee;
    if (next === charge) break;
    charge = next;
  }
  return estimateLocalFeeKobo(charge);
}

export function formatNgn(kobo: number): string {
  return `₦${(kobo / 100).toLocaleString('en-NG', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}
