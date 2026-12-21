import { Component, inject } from '@angular/core';
import { ActivatedRoute, RouterLink, RouterLinkActive } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';

export type LegalSlug = 'terms' | 'privacy' | 'acceptable-use' | 'shipping' | 'returns';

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
  terms: {
    slug: 'terms',
    title: 'Terms of Service',
    updated: '21 December 2026',
    summary:
      'These terms are the agreement between you and PAVLAB TECHNOLOGIES LTD, which runs Oja. By creating an account or placing an order, you agree to them.',
    sections: [
      {
        heading: 'Who we are',
        body: [
          'Oja is a campus marketplace operated by PAVLAB TECHNOLOGIES LTD, a company registered in Nigeria (“Oja”, “we”, “us”).',
          'Oja connects students with campus stalls and campus delivery runners. Stalls sell their own goods; Oja provides the marketplace, payments, and support.',
        ],
      },
      {
        heading: 'Your account',
        body: [
          'Give accurate details (name, phone, email, campus) and keep them up to date.',
          'Keep your login private. You are responsible for activity on your account; tell us at support@ojaoncampus.com if you think it has been misused.',
          'Oja is meant for users aged 18 and over. If you are under 18, use Oja only with the consent of a parent or guardian.',
        ],
      },
      {
        heading: 'Buying on Oja',
        body: [
          'When you place an order, you are buying from the stall, not from Oja. The stall is responsible for the goods, their description, and their quality.',
          'Prices are set by stalls. A campus fee and any delivery fee are shown at checkout before you pay.',
          'Online payments are processed by Paystack. Pickup codes, delivery, cancellations and refunds follow our Shipping & Fulfilment and Returns & Refunds policies.',
        ],
      },
      {
        heading: 'Selling on Oja (stalls)',
        body: [
          'Stalls must complete onboarding, keep listings accurate, and fulfil paid orders promptly or cancel and refund them.',
          'To receive payouts, a stall owner completes a one-time identity check (BVN match through Paystack) and adds a settlement bank account in the stall’s or owner’s name.',
          'Sales are settled through Paystack split payments to the stall’s settlement account. Stall plans and any fees are shown in the stall dashboard before you commit.',
          'Stalls must follow the Acceptable Use Policy. Oja may hold payouts, hide listings, or suspend a stall when fraud, abuse, or policy breaches are suspected.',
        ],
      },
      {
        heading: 'Delivery runners',
        body: [
          'Runners who opt in collect orders from stalls and hand them to buyers on campus using the codes shown in the app.',
          'Runners must handle orders honestly and promptly, and must not open, swap, or keep goods.',
        ],
      },
      {
        heading: 'Content you add',
        body: [
          'You keep ownership of photos, listings, reviews, and messages you add. You allow Oja to display and use them to run and promote the marketplace.',
          'Do not upload content you do not have the right to share, or content that breaks the Acceptable Use Policy.',
        ],
      },
      {
        heading: 'Suspension and closing accounts',
        body: [
          'You can stop using Oja at any time and ask us to close your account (see the Privacy Policy for what we keep).',
          'We may suspend or close accounts that break these terms, put other users at risk, or are needed to comply with the law.',
        ],
      },
      {
        heading: 'Our responsibility',
        body: [
          'We work to keep Oja available and secure, but we cannot promise it will always be uninterrupted or error-free.',
          'Oja is not responsible for goods sold by stalls, but we help resolve order problems through order issues and our Returns & Refunds Policy.',
          'Nothing in these terms limits rights you have under Nigerian consumer protection law that cannot be limited.',
        ],
      },
      {
        heading: 'Changes and law',
        body: [
          'We may update these terms. If changes are significant, we will tell you in the app or by email before they apply.',
          'These terms are governed by the laws of the Federal Republic of Nigeria.',
          'Questions: support@ojaoncampus.com.',
        ],
      },
    ],
  },
  privacy: {
    slug: 'privacy',
    title: 'Privacy Policy',
    updated: '21 December 2026',
    summary:
      'This policy explains what personal data Oja collects, why, who we share it with, and the rights you have under the Nigeria Data Protection Act 2023. PAVLAB TECHNOLOGIES LTD is the data controller.',
    sections: [
      {
        heading: 'What we collect',
        body: [
          'Account details: name, username, email, phone number, campus, profile photo, and how you signed in (email, Google, or Facebook).',
          'Orders: items, amounts, payment references, pickup or delivery details, delivery addresses and phone numbers you give, order chat messages, reviews, and order issues.',
          'Stall owners: stall details, settlement bank name and account number, and the result of a one-time BVN identity check. Oja stores only the last four digits of your BVN, never the full number.',
          'Support: messages you send to Bode, support tickets, emails, and WhatsApp chats with Oja.',
          'Usage: pages viewed, device and browser type, and errors, collected with analytics cookies and similar storage.',
          'We do not collect card numbers — Paystack handles card details directly.',
        ],
      },
      {
        heading: 'Why we use it',
        body: [
          'To run your account and the marketplace: show stalls and products, take orders, process payments and payouts, and arrange pickup or delivery (contract).',
          'To verify stall owners and prevent fraud, chargebacks, and abuse (legitimate interests and legal obligations).',
          'To send order receipts, status updates, and security messages by email, SMS, WhatsApp, or app notifications (contract).',
          'To answer support requests and resolve disputes (contract and legitimate interests).',
          'To understand how Oja is used and fix problems (legitimate interests). You can block analytics cookies in your browser.',
          'To keep financial and tax records the law requires (legal obligation).',
        ],
      },
      {
        heading: 'Who we share it with',
        body: [
          'Stalls and runners: the stall you buy from and the runner delivering your order see what they need to fulfil it (name, order, pickup or delivery details, phone).',
          'Paystack: payments, refunds, BVN identity checks, and stall settlement.',
          'Brevo: sending emails and SMS. Zoho: our support inbox.',
          'Meta (WhatsApp): order and support messages when you chat with Oja on WhatsApp.',
          'Amazon Web Services: hosting for our servers, database, and uploaded photos.',
          'PostHog: product analytics and error reports.',
          'AI providers (OpenAI, Google, Groq): to draft replies in our support assistant, Bode. We send only what is needed to answer the request.',
          'Authorities: when the law requires it, or to protect users and Oja from fraud or harm.',
          'We do not sell your personal data.',
        ],
      },
      {
        heading: 'Where it is stored',
        body: [
          'Some of these providers store or process data outside Nigeria (for example in the European Union and the United States). We use providers that apply appropriate safeguards, as the Nigeria Data Protection Act requires.',
        ],
      },
      {
        heading: 'How long we keep it',
        body: [
          'Account data: while your account is open. When you ask us to delete your account, we delete or anonymise your data, except what we must keep.',
          'Orders and payment records: as long as Nigerian tax and financial record-keeping laws require.',
          'Support messages and analytics: only as long as they are useful to run and improve Oja.',
        ],
      },
      {
        heading: 'Your rights',
        body: [
          'You can ask to see, correct, download, or delete your personal data, object to or restrict some uses, and withdraw consent where we rely on it.',
          'Email privacy@ojaoncampus.com from the email on your account. We reply within 30 days and may ask you to confirm your identity.',
          'If you are not satisfied, you can complain to the Nigeria Data Protection Commission (NDPC).',
        ],
      },
      {
        heading: 'Security',
        body: [
          'Connections to Oja use HTTPS, passwords are stored hashed, and access to stall and payment data is limited to staff who need it.',
          'No system is perfectly secure. If a breach affects your data, we will tell you and the NDPC as the law requires.',
        ],
      },
      {
        heading: 'Children',
        body: [
          'Oja is built for university communities and is meant for users aged 18 and over. Users under 18 should use Oja only with a parent or guardian’s consent.',
        ],
      },
      {
        heading: 'Changes and contact',
        body: [
          'We will update this page when our practices change and tell you about significant changes in the app or by email.',
          'Privacy questions and requests: privacy@ojaoncampus.com. Everything else: support@ojaoncampus.com.',
        ],
      },
    ],
  },
};

const NAV: { slug: LegalSlug; label: string }[] = [
  { slug: 'terms', label: 'Terms' },
  { slug: 'privacy', label: 'Privacy' },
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
        const slug = (data['slug'] as LegalSlug) || 'terms';
        return DOCS[slug] || DOCS['terms'];
      }),
    ),
    { initialValue: DOCS['terms'] },
  );
}
