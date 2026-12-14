import type { Core } from '@strapi/strapi';
import { getOps } from '../settings';
import { paystackPaymentProvider } from './paystack-adapter';
import type { PaymentProvider, PaymentProviderId } from './types';

export type { PaymentProvider, PaymentProviderId, InitiatePaymentInput } from './types';

const providers: Record<PaymentProviderId, PaymentProvider> = {
  paystack: paystackPaymentProvider,
};

/** Active PSP from Ops. Today only Paystack is registered — add adapters here later. */
export async function getActivePaymentProvider(strapi: Core.Strapi): Promise<PaymentProvider> {
  const ops = await getOps(strapi);
  const id = (ops?.paymentProvider || 'paystack') as PaymentProviderId;
  const provider = providers[id] || providers.paystack;
  if (provider.id === 'paystack' && !ops?.paystackEnabled) {
    throw new Error('Turn on Paystack in Admin → Settings');
  }
  return provider;
}
