import type { Core } from '@strapi/strapi';
import {
  createPaystackSubaccount,
  initiatePaystackPayment,
  refundPaystackPayment,
  verifyPaystackPayment,
} from '../paystack';
import type { InitiatePaymentInput, PaymentProvider } from './types';

export const paystackPaymentProvider: PaymentProvider = {
  id: 'paystack',

  async initiate(strapi: Core.Strapi, input: InitiatePaymentInput) {
    return initiatePaystackPayment(strapi, {
      email: input.email,
      amountNaira: input.amountMajor,
      currency: input.currency,
      transactionRef: input.transactionRef,
      callbackUrl: input.callbackUrl,
      subaccountCode: input.subaccountCode,
      mainChargeKobo: input.mainChargeMinor,
      split: input.split,
      metadata: input.metadata,
    });
  },

  async verify(strapi, reference) {
    const data = await verifyPaystackPayment(strapi, reference);
    return (data as Record<string, unknown>) || null;
  },

  async refund(strapi, transactionRef, amountMinor) {
    return refundPaystackPayment(strapi, transactionRef, amountMinor);
  },

  async createSettlementAccount(strapi, input) {
    return createPaystackSubaccount(strapi, input);
  },
};
