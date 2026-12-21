import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';

export type LegalSlug = 'acceptable-use' | 'shipping' | 'returns';

type LegalDoc = {
  slug: LegalSlug;
  title: string;
  updated: string;
  summary: string;
  sections: { heading: string; body: string[] }[];
};

const DOCS: Record<LegalSlug, LegalDoc> = {
  'acceptable-use': {
    slug: 'acceptable-use',
    title: 'Acceptable Use Policy',
    updated: '14 December 2026',
    summary:
      'Oja is a campus marketplace for students and verified stalls. This policy covers what you may and may not do on the platform.',
    sections: [
      {
        heading: 'Who this applies to',
        body: [
          'Buyers, stall sellers, campus delivery runners, and anyone using Oja websites, apps, WhatsApp desk, or related services.',
        ],
      },
      {
        heading: 'Allowed use',
        body: [
          'Browse and buy lawful goods offered by campus stalls for personal use.',
          'Open and run a stall after completing Oja’s onboarding and any verification we require (including bank details for settlement).',
          'Communicate about real orders through in-app order chat or channels Oja provides.',
          'Use campus pickup or campus delivery where those options are offered.',
        ],
      },
      {
        heading: 'Not allowed',
        body: [
          'Illegal goods or services, weapons, drugs, counterfeit items, stolen property, or anything restricted by Nigerian law or campus rules.',
          'Fraud, fake listings, price manipulation, chargeback abuse, or impersonating another person or stall.',
          'Harassment, hate, threats, or sharing another student’s private data without consent.',
          'Circumventing fees, splits, suspensions, or security controls; scraping at scale; or attacking Oja systems.',
          'Selling as a fulfilment warehouse or drop-shipping from outside the campus model while claiming to be a local stall, unless Oja has approved that model in writing.',
        ],
      },
      {
        heading: 'Vendor standards',
        body: [
          'List accurate photos, prices, stock, and pickup or delivery expectations.',
          'Fulfil paid orders promptly or cancel/refund when you cannot.',
          'Keep settlement bank details accurate and only under accounts you control.',
          'Oja may keep stalls pending, suspend, or remove access when risk, abuse, or policy breaches appear.',
        ],
      },
      {
        heading: 'Enforcement',
        body: [
          'We may warn, hide listings, hold payouts that landed on our main account, suspend accounts, or involve campus authorities or law enforcement when needed.',
          'Questions: reply through Bode / in-app support, or email support@ojaoncampus.com (mark “Acceptable use”).',
        ],
      },
    ],
  },
  shipping: {
    slug: 'shipping',
    title: 'Shipping & Fulfilment Policy',
    updated: '14 December 2026',
    summary:
      'Oja is not a warehouse. Goods are fulfilled by third-party campus stalls. Buyers choose campus pickup or campus delivery where available.',
    sections: [
      {
        heading: 'How fulfilment works',
        body: [
          'Each stall sells its own goods. Oja does not store inventory in a central fulfilment centre.',
          'After payment (or confirmed cash collection where offered), the stall prepares the order for pickup or for a campus runner.',
        ],
      },
      {
        heading: 'Campus pickup',
        body: [
          'The buyer collects from the stall’s stated pickup point on campus.',
          'Pickup codes or instructions shown in the order may be required. Present them when collecting.',
          'If you miss the agreed window, contact the stall through order chat; the stall may hold, rearrange, or cancel according to availability.',
        ],
      },
      {
        heading: 'Campus delivery',
        body: [
          'Where delivery is offered, a campus runner may collect from the stall and drop off at the buyer’s campus location.',
          'A delivery fee may apply (shown at checkout). Minimum cart rules can apply per stall.',
          'Delivery timing depends on stall readiness, runner availability, and campus access — it is not same-day courier shipping nationwide.',
        ],
      },
      {
        heading: 'What we do not offer',
        body: [
          'No inter-city courier shipping from an Oja warehouse.',
          'No guarantee of fixed delivery times outside what the stall and runner can reasonably do on that campus.',
          'International shipping is not available.',
        ],
      },
      {
        heading: 'Problems with fulfilment',
        body: [
          'If an order is late, incomplete, or never handed over, open an order issue in the app so Oja ops can help between you and the stall.',
          'See our Returns & Refunds Policy for refunds and cancellations.',
        ],
      },
    ],
  },
  returns: {
    slug: 'returns',
    title: 'Returns & Refunds Policy',
    updated: '14 December 2026',
    summary:
      'Campus goods are often prepared to order. Refunds and returns are handled through order issues and Oja ops, with online payments refunded via Paystack when approved.',
    sections: [
      {
        heading: 'Cancellations',
        body: [
          'Unpaid orders can be cancelled without a charge.',
          'After payment, cancellation depends on whether the stall has started preparing or handed off the order. Ask early via order chat or an order issue.',
        ],
      },
      {
        heading: 'Returns',
        body: [
          'Because many campus items are food, custom, or immediate-use goods, returns are not automatic.',
          'If an item is wrong, missing, damaged, or not as described, report it promptly through the in-app order issue flow with clear details (and photos when useful).',
          'Approved returns or make-goods are arranged case by case with the stall (replacement, partial credit, or refund).',
        ],
      },
      {
        heading: 'Refunds',
        body: [
          'Online (Paystack) refunds, when approved by Oja ops, are processed through Paystack on the original transaction back to the original payment method.',
          'Timing to see money in your bank or card follows your bank and Paystack — often a few working days.',
          'If a sale had been held on the stall’s Oja ledger (fallback when split settlement was not applied), Oja adjusts that ledger when refunding.',
        ],
      },
      {
        heading: 'Disputes',
        body: [
          'Buyers and stalls should first use order chat to resolve issues.',
          'If you cannot agree, keep the order issue open so Oja ops can review both sides and decide on refund, resolution, or no action.',
          'Card chargebacks follow Paystack’s and the card network’s process; we may request evidence from both parties.',
        ],
      },
      {
        heading: 'Contact',
        body: [
          'Use Bode or in-app support from your order, or email support@ojaoncampus.com with your order reference (mark “Refund” or “Dispute”).',
        ],
      },
    ],
  },
};

const NAV: { slug: LegalSlug; label: string }[] = [
  { slug: 'acceptable-use', label: 'Acceptable use' },
  { slug: 'shipping', label: 'Shipping' },
  { slug: 'returns', label: 'Returns' },
];

@Component({
  selector: 'app-legal',
  imports: [RouterLink, RouterLinkActive],
  templateUrl: './legal.component.html',
  styleUrl: './legal.component.scss',
})
export class LegalComponent {
  private readonly route = inject(ActivatedRoute);

  readonly nav = NAV;

  readonly doc = toSignal(
    this.route.data.pipe(
      map((data) => {
        const slug = (data['slug'] as LegalSlug) || 'acceptable-use';
        return DOCS[slug] || DOCS['acceptable-use'];
      }),
    ),
    { initialValue: DOCS['acceptable-use'] },
  );
}
