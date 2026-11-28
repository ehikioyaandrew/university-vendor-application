import type { Core } from '@strapi/strapi';
import { agentById, agentForJob, type AgentId, type JobType } from './roster';
import {
  feedbackIntake,
  openTicketPlan,
  proposeBackendFix,
  proposeFrontendFix,
  type JobResult,
} from './support';

export type { JobResult };

function parsePrice(text: string) {
  const naira = text.match(/(?:₦|naira|ngn)?\s*(\d{2,7})/i);
  if (!naira) return null;
  return Math.max(0, Math.round(Number(naira[1])));
}

function guessCategory(text: string) {
  const t = text.toLowerCase();
  if (/jollof|rice|food|chops|snack|drink|meal|soup|beans|yam/.test(t)) return 'Food';
  if (/wig|dress|shoe|fashion|tee|cloth|bag|jean/.test(t)) return 'Fashion';
  if (/cream|soap|perfume|beauty|makeup|hair|nail/.test(t)) return 'Beauty';
  if (/phone|charger|gadget|earbud|laptop|cable|power/.test(t)) return 'Gadgets';
  if (/print|bind|xerox|photocopy|laminat/.test(t)) return 'Print';
  return 'Food';
}

function draftListing(input: string): JobResult {
  const agent = agentForJob('listing_draft');
  const clean = input.replace(/\s+/g, ' ').trim();
  const price = parsePrice(clean) ?? 1000;
  const category = guessCategory(clean);
  const withoutPrice = clean
    .replace(/₦\s*\d[\d,]*/gi, '')
    .replace(/\b\d{2,7}\b/g, '')
    .replace(/\bnaira\b/gi, '')
    .trim();
  const name =
    withoutPrice
      .split(/[.,\n]/)[0]
      .trim()
      .slice(0, 48) || `${category} item`;
  const description =
    withoutPrice.length > 8
      ? withoutPrice.slice(0, 280)
      : `${name} available for campus pickup. Message the stall for timing.`;

  return {
    agentId: agent.id,
    status: 'needs_confirm',
    title: 'Listing draft ready',
    summary: `${agent.name} drafted “${name}” · ₦${price.toLocaleString('en-NG')} · ${category}. Confirm before publishing.`,
    output: {
      name: name.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60),
      price,
      categoryHint: category,
      description,
      unit: /pack|plate|pair|set/i.test(clean) ? 'per pack' : '',
      details: [
        { label: 'Pickup', value: 'At the stall' },
        { label: 'Campus', value: 'Same university' },
      ],
      confirmRequired: true,
    },
  };
}

function marketSearch(input: string, catalog: { name: string; price: number; shop?: string; category?: string }[]): JobResult {
  const agent = agentForJob('market_search');
  const q = input.toLowerCase();
  const hits = catalog
    .filter((row) => `${row.name} ${row.shop || ''} ${row.category || ''}`.toLowerCase().includes(q.replace(/find|show|any|please/g, '').trim() || q))
    .slice(0, 5);
  if (!hits.length) {
    return {
      agentId: agent.id,
      status: 'done',
      title: 'No match yet',
      summary: `${agent.name} found no live items for “${input.trim()}”. Try another keyword or campus filter.`,
      output: { items: [] },
    };
  }
  return {
    agentId: agent.id,
    status: 'done',
    title: `${hits.length} pick(s)`,
    summary: `${agent.name} found ${hits.length} option(s). Top: ${hits[0].name} · ₦${hits[0].price.toLocaleString('en-NG')}.`,
    output: { items: hits },
  };
}

function orderStatus(input: string): JobResult {
  const agent = agentForJob('order_status');
  const code = (input.match(/oja[a-z0-9-]+/i) || input.match(/\b[a-z0-9]{6,}\b/i) || ['that order'])[0];
  return {
    agentId: agent.id,
    status: 'done',
    title: 'Order help',
    summary: `${agent.name} can track ${code} once it’s on the seller desk: Placed → Accepted → Preparing → Ready → Collected.`,
    output: {
      stages: ['placed', 'accepted', 'preparing', 'ready', 'collected'],
      hint: 'Open My orders (buyer) or Orders (seller) for live status.',
    },
  };
}

function whatsappReply(input: string): JobResult {
  const agent = agentForJob('whatsapp_reply');
  const t = input.toLowerCase();
  let reply = 'Hi on Oja Campus — I can help you find a stall, check an order, or draft a listing. What do you need?';
  let handoff: JobType = 'route';
  if (/order|pickup|ready|collect/.test(t)) {
    reply = 'I can check pickup status. Send your order code or stall name.';
    handoff = 'order_status';
  } else if (/jollof|food|buy|stall|wig|charger/.test(t)) {
    reply = 'Tell me what you want and your campus — I’ll suggest open stalls.';
    handoff = 'market_search';
  } else if (/list|add item|sell|stock/.test(t)) {
    reply = 'Send the item name, price, and a short description — Kemi will draft it for your shelf.';
    handoff = 'listing_draft';
  } else if (/exam|assignment|cbt|solve|question/.test(t)) {
    reply = 'Study mode: send the question text (or describe it). Tayo will explain step by step.';
    handoff = 'study_explain';
  }
  return {
    agentId: agent.id,
    status: 'done',
    title: 'WhatsApp draft reply',
    summary: `${agent.name} drafted a reply and may hand off to ${handoff}.`,
    output: { reply, handoff },
  };
}

function studyExplain(input: string): JobResult {
  const agent = agentForJob('study_explain');
  const text = input.trim();
  if (text.length < 8) {
    return {
      agentId: agent.id,
      status: 'failed',
      title: 'Need a question',
      summary: `${agent.name} needs the full question text (or a clearer photo description).`,
      output: {},
    };
  }
  return {
    agentId: agent.id,
    status: 'done',
    title: 'Study outline',
    summary: `${agent.name} prepared a study-aid outline. Plug in OPENAI_API_KEY for fuller solutions later.`,
    output: {
      approach: [
        'Restate what the question is asking in your own words.',
        'List known formulas / definitions that apply.',
        'Solve step by step; check units and assumptions.',
        'Write a one-line final answer, then a short explanation.',
      ],
      questionPreview: text.slice(0, 240),
      disclaimer: 'Study aid only — understand the steps; don’t submit blind copies.',
    },
  };
}

function trustReview(input: string): JobResult {
  const agent = agentForJob('trust_review');
  const t = input.toLowerCase();
  let severity: 'low' | 'medium' | 'high' = 'low';
  const flags: string[] = [];
  if (/scam|fraud|fake|steal|hack/.test(t)) {
    severity = 'high';
    flags.push('Possible scam language');
  }
  if (/spam|crypto|forex|bet|loan/.test(t)) {
    severity = severity === 'high' ? 'high' : 'medium';
    flags.push('Off-campus spam risk');
  }
  if (!flags.length) flags.push('No strong risk keywords');
  const escalate = severity === 'high';
  return {
    agentId: agent.id,
    status: escalate ? 'escalated' : 'done',
    title: escalate ? 'Needs owner review' : 'Trust check',
    summary: `${agent.name} marked severity ${severity}. ${flags.join('; ')}.`,
    output: { severity, flags },
    escalateToOwner: escalate,
    escalateReason: escalate ? 'High trust risk — Pawpaw should ping the human owner.' : undefined,
  };
}

async function pulseDigest(strapi: Core.Strapi): Promise<JobResult> {
  const agent = agentForJob('pulse_digest');
  const shops = await strapi.documents('api::shop.shop').findMany({ limit: 500 });
  const orders = await strapi.documents('api::order.order').findMany({
    sort: 'createdAt:desc',
    limit: 200,
  });
  const live = shops.filter((s) => s.status === 'live' || !s.status).length;
  const pending = shops.filter((s) => s.status === 'pending').length;
  const suspended = shops.filter((s) => s.status === 'suspended').length;
  const openOrders = orders.filter((o) => {
    const stage = o.fulfillmentStatus || 'placed';
    return o.status !== 'cancelled' && ['placed', 'accepted', 'preparing', 'ready'].includes(String(stage));
  }).length;
  const owing = orders.filter((o) => o.status === 'owed').length;
  return {
    agentId: agent.id,
    status: 'done',
    title: 'Campus pulse',
    summary: `${agent.name}: ${live} live · ${pending} pending · ${openOrders} open pickups · ${owing} owing.`,
    output: {
      shops: shops.length,
      live,
      pending,
      suspended,
      openOrders,
      owing,
      recentOrders: orders.length,
    },
  };
}

function routeIntent(input: string): JobType {
  const t = input.toLowerCase();
  if (/digest|pulse|health|overview|how is (the )?platform/.test(t)) return 'pulse_digest';
  if (/scam|fraud|fake|spam|abuse|ban/.test(t)) return 'trust_review';
  if (/frontend fix|ui fix|propose.*frontend|remi/.test(t)) return 'propose_frontend_fix';
  if (/backend fix|api fix|propose.*backend|segun/.test(t)) return 'propose_backend_fix';
  if (/open ticket|create ticket|log ticket|tomi/.test(t)) return 'open_ticket';
  if (/feedback|complaint|issue|report|broken|not working|vendor said|student said/.test(t)) {
    return 'feedback_intake';
  }
  if (/exam|assignment|cbt|solve|explain|question|homework/.test(t)) return 'study_explain';
  if (/whatsapp|reply to|message buyer|message seller/.test(t)) return 'whatsapp_reply';
  if (/list|draft|add item|shelf|sell this|product description/.test(t)) return 'listing_draft';
  if (/order|pickup|ready|collect|fulfill/.test(t)) return 'order_status';
  if (/find|search|jollof|stall|buy|market|where can/.test(t)) return 'market_search';
  return 'whatsapp_reply';
}

async function loadCatalog(strapi: Core.Strapi) {
  const products = await strapi.documents('api::product.product').findMany({
    populate: { shop: true, category: true },
    limit: 200,
  });
  return products
    .filter((p) => p.shop && (p.shop.status === 'live' || !p.shop.status))
    .map((p) => ({
      name: String(p.name || 'Item'),
      price: Number(p.price) || 0,
      shop: p.shop?.name ? String(p.shop.name) : undefined,
      category: p.category?.name ? String(p.category.name) : undefined,
      documentId: p.documentId,
    }));
}

/** Optional OpenAI enrichment — falls back silently if unset/fails. */
async function maybeLlmPolish(agentId: AgentId, userText: string, base: JobResult): Promise<JobResult> {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return base;
  const agent = agentById(agentId);
  if (!agent) return base;
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.OJA_AI_MODEL || 'gpt-4o-mini',
        temperature: 0.4,
        messages: [
          { role: 'system', content: agent.training },
          {
            role: 'user',
            content: `User request:\n${userText}\n\nDraft system result JSON:\n${JSON.stringify(base.output)}\n\nReturn a short improved summary (2 sentences max) only as plain text.`,
          },
        ],
      }),
    });
    if (!res.ok) return base;
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const summary = json.choices?.[0]?.message?.content?.trim();
    if (!summary) return base;
    return { ...base, summary };
  } catch {
    return base;
  }
}

export async function runAiJob(
  strapi: Core.Strapi,
  input: { jobType?: JobType | string; message: string; agentId?: string },
): Promise<JobResult> {
  const message = String(input.message || '').trim();
  if (!message) {
    return {
      agentId: 'pawpaw',
      status: 'failed',
      title: 'Empty job',
      summary: 'Pawpaw needs a message or task description.',
      output: {},
    };
  }

  let jobType = (input.jobType as JobType) || 'route';
  if (jobType === 'route') jobType = routeIntent(message);

  const pawpaw = agentById('pawpaw')!;
  let result: JobResult;

  switch (jobType) {
    case 'listing_draft':
      result = draftListing(message);
      break;
    case 'market_search':
      result = marketSearch(message, await loadCatalog(strapi));
      break;
    case 'order_status':
      result = orderStatus(message);
      break;
    case 'whatsapp_reply':
      result = whatsappReply(message);
      break;
    case 'study_explain':
      result = studyExplain(message);
      break;
    case 'trust_review':
      result = trustReview(message);
      break;
    case 'pulse_digest':
      result = await pulseDigest(strapi);
      break;
    case 'feedback_intake':
      result = feedbackIntake(message);
      break;
    case 'open_ticket':
      result = openTicketPlan(message);
      break;
    case 'propose_frontend_fix':
      result = proposeFrontendFix(message);
      break;
    case 'propose_backend_fix':
      result = proposeBackendFix(message);
      break;
    case 'escalate':
      result = {
        agentId: 'pawpaw',
        status: 'escalated',
        title: 'Escalated to owner',
        summary: `Pawpaw flagged this for you: ${message.slice(0, 180)}`,
        output: { message },
        escalateToOwner: true,
        escalateReason: message.slice(0, 280),
      };
      break;
    default:
      result = whatsappReply(message);
  }

  if (input.agentId && input.agentId !== result.agentId && input.agentId !== 'pawpaw') {
    // Keep assigned worker unless boss override.
  }

  result = await maybeLlmPolish(result.agentId, message, result);

  if (result.escalateToOwner) {
    result.summary = `${pawpaw.name} → owner: ${result.summary}`;
  } else if (result.agentId !== 'pawpaw') {
    result.summary = `${pawpaw.name} assigned ${agentById(result.agentId)?.name || result.agentId}. ${result.summary}`;
  }

  return result;
}
