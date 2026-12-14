import type { Core } from '@strapi/strapi';

/** Thin PSP surface — Paystack is the live adapter; others can plug in later. */
export type PaymentProviderId = 'paystack';

export type InitiatePaymentInput = {
  email: string;
  amountMajor: number;
  currency: string;
  transactionRef: string;
  callbackUrl?: string;
  subaccountCode?: string | null;
  mainChargeMinor?: number | null;
  split?: {
    type: 'flat';
    bearer_type: 'account';
    subaccounts: { subaccount: string; share: number }[];
  } | null;
  metadata?: Record<string, unknown>;
};

export type InitiatePaymentResult = {
  checkoutUrl: string;
  accessCode: string;
  reference: string;
  publicKey: string;
  raw?: unknown;
};

export type SettlementAccountInput = {
  businessName: string;
  accountNumber: string;
  bankCode: string;
  percentageCharge?: number;
};

export type PaymentProvider = {
  id: PaymentProviderId;
  initiate(strapi: Core.Strapi, input: InitiatePaymentInput): Promise<InitiatePaymentResult>;
  verify(strapi: Core.Strapi, reference: string): Promise<Record<string, unknown> | null>;
  refund(
    strapi: Core.Strapi,
    transactionRef: string,
    amountMinor?: number,
  ): Promise<unknown>;
  createSettlementAccount(
    strapi: Core.Strapi,
    input: SettlementAccountInput,
  ): Promise<string>;
};
