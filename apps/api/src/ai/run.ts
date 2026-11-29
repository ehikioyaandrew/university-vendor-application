import type { Core } from '@strapi/strapi';
import { completeChat } from './llm';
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
  const naira = text.match(/(?:₦|naira|ngn)\s*(\d{2,7})/i) || text.match(/\b(\d{3,7})\s*(?:naira|ngn)?\b/i);
  if (!naira) return null;
  const value = Math.max(0, Math.round(Number(naira[1])));
  // Ignore tiny numbers that are sizes (e.g. 50ml) when "ml/cl/g" follows nearby.
  if (value < 100 && /\d+\s*(ml|cl|g|kg|litre|liter)/i.test(text)) return null;
  return value;
}

/** Campus-typical shelf prices when the seller didn't type a number. */
function guessCampusPrice(text: string): { price: number; unit: string; why: string } | null {
  const t = text.toLowerCase();
  const book: { re: RegExp; price: number; unit: string; why: string }[] = [
    { re: /\bfanta\b|\bcoke\b|\bcoca[-\s]?cola\b|\bsprite\b|\bpepsi\b|\bmirinda\b|\b7\s*up\b|\bsoft drink\b|\bsoda\b/, price: 400, unit: 'per bottle', why: 'soft drink' },
    { re: /\bwater\b|\beva\b|\blaquelle\b|\bbottled water\b/, price: 200, unit: 'per bottle', why: 'water' },
    { re: /\bmalt\b|\bamstel\b|\bguinness\b|\bbeer\b/, price: 600, unit: 'per bottle', why: 'malt/beer' },
    { re: /\byoghurt\b|\byogurt\b|\bhollandia\b/, price: 700, unit: 'per pack', why: 'yoghurt' },
    { re: /\bjollof\b|\bfried rice\b|\brice and (chicken|stew|beef|fish)\b|\bofada\b/, price: 1500, unit: 'per plate', why: 'rice plate' },
    { re: /\bpuff[-\s]?puff\b|\bmoi[-\s]?moi\b|\bakara\b|\bsamosa\b|\bspring roll\b|\bsnack\b/, price: 500, unit: 'per pack', why: 'snack' },
    { re: /\bshawarma\b|\bburger\b|\bpizza\b|\bsuaya\b|\bsuya\b/, price: 2000, unit: 'per pack', why: 'fast food' },
    { re: /\begg\b|\bbread\b|\bagege\b/, price: 800, unit: 'per pack', why: 'breakfast' },
    { re: /\bwig\b|\bbone straight\b|\bfrontal\b/, price: 15000, unit: 'per piece', why: 'wig' },
    { re: /\bdress\b|\bgown\b|\btop\b|\btee\b|\bt-shirt\b/, price: 5000, unit: 'per piece', why: 'fashion' },
    { re: /\bshoe\b|\bsneaker\b|\bslipper\b|\bcrocs\b/, price: 8000, unit: 'per pair', why: 'footwear' },
    { re: /\bcream\b|\blotion\b|\bsoap\b|\bperfume\b|\bmakeup\b/, price: 2500, unit: 'per pack', why: 'beauty' },
    { re: /\bcharger\b|\bcable\b|\bearpod\b|\bearbud\b|\bpower bank\b/, price: 3500, unit: 'per piece', why: 'gadget' },
    { re: /\bphone\b|\bandroid\b|\biphone\b/, price: 45000, unit: 'per piece', why: 'phone' },
    { re: /\bprint\b|\bphotocopy\b|\bbinding\b|\blaminat/, price: 200, unit: 'per copy', why: 'print' },
  ];
  for (const row of book) {
    if (row.re.test(t)) return { price: row.price, unit: row.unit, why: row.why };
  }
  return null;
}

function guessCategory(text: string) {
  const t = text.toLowerCase();
  if (
    /fanta|coke|sprite|pepsi|mirinda|7\s*up|malt|amstel|guinness|soft drink|soda|\bdrink\b|\bbeverage\b|\bwater\b|\beva\b|\blaquelle\b|yoghurt|yogurt|hollandia|juice|zobo|chapman/
      .test(t)
  ) {
    return 'Drinks';
  }
  if (/jollof|rice|food|chops|snack|meal|soup|beans|yam|shawarma|burger|suya|puff|moi|egg|bread/.test(t)) {
    return 'Food';
  }
  if (/wig|dress|shoe|fashion|tee|t-shirt|cloth|bag|jean|sneaker|gown/.test(t)) return 'Fashion';
  if (/cream|soap|perfume|beauty|makeup|hair|nail|lotion/.test(t)) return 'Beauty';
  if (/phone|charger|gadget|earbud|earpod|laptop|cable|power/.test(t)) return 'Gadgets';
  if (/print|bind|xerox|photocopy|laminat/.test(t)) return 'Print';
  return 'Food';
}

function guessUnit(text: string, fallback = '') {
  const t = text.toLowerCase();
  if (/per\s+plate|plate/.test(t)) return 'per plate';
  if (/per\s+bottle|bottle|can/.test(t)) return 'per bottle';
  if (/per\s+pair|pair|shoes?/.test(t)) return 'per pair';
  if (/per\s+pack|pack|sachet/.test(t)) return 'per pack';
  if (/per\s+copy|copy|page/.test(t)) return 'per copy';
  if (/per\s+piece|piece/.test(t)) return 'per piece';
  return fallback;
}

function draftListing(input: string): JobResult {
  const agent = agentForJob('listing_draft');
  const clean = input.replace(/\s+/g, ' ').trim();
  const typedPrice = parsePrice(clean);
  const campus = typedPrice == null ? guessCampusPrice(clean) : null;
  const price = typedPrice ?? campus?.price ?? 1000;
  const priceSource = typedPrice != null ? 'typed' : campus ? 'campus_guess' : 'default';
  const category = guessCategory(clean);
  const withoutPrice = clean
    .replace(/(?:₦|naira|ngn)\s*\d[\d,]*/gi, '')
    .replace(/\b\d{3,7}\b/g, '')
    .replace(/\bnaira\b/gi, '')
    .trim();
  const name =
    withoutPrice
      .split(/[.,\n]/)[0]
      .trim()
      .slice(0, 48) || `${category} item`;
  const titled = name.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 60);
  const unit = guessUnit(clean, campus?.unit || '');
  const description =
    withoutPrice.length > 8
      ? withoutPrice.slice(0, 280)
      : `${titled} available for campus pickup. Message the stall for timing.`;

  const priceNote =
    priceSource === 'typed'
      ? ''
      : priceSource === 'campus_guess'
        ? ` Guessed ₦${price.toLocaleString('en-NG')} for a campus ${campus?.why} — change if your price differs.`
        : ' No price in your note, so she used ₦1,000 as a placeholder — edit before save.';

  return {
    agentId: agent.id,
    status: 'needs_confirm',
    title: 'Listing draft ready',
    summary: `${agent.name} drafted “${titled}” · ₦${price.toLocaleString('en-NG')} · ${category}.${priceNote} Confirm before publishing.`,
    output: {
      name: titled,
      price,
      categoryHint: category,
      description,
      unit,
      details: [
        { label: 'Pickup', value: 'At the stall' },
        { label: 'Campus', value: 'Same university' },
      ],
      confirmRequired: true,
      priceSource,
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

function reviewLooksSafe(comment: string) {
  const t = comment.toLowerCase();
  return !/scam|fraud|fake|hack|crypto|forex|bet|loan|spam/.test(t);
}

async function homepageCurate(strapi: Core.Strapi): Promise<JobResult> {
  const agent = agentForJob('homepage_curate');
  const shops = await strapi.documents('api::shop.shop').findMany({
    populate: { university: true, cover: true, products: true },
    limit: 200,
  });
  const live = shops.filter((shop) => shop.status === 'live' || !shop.status);
  const reviews = await strapi.documents('api::review.review').findMany({
    populate: { shop: { populate: ['university'] }, author: true },
    sort: 'createdAt:desc',
    limit: 80,
  });

  const reviewStats = new Map<string, { count: number; stars: number }>();
  for (const row of reviews) {
    const id = row.shop?.documentId;
    if (!id) continue;
    const prev = reviewStats.get(id) || { count: 0, stars: 0 };
    prev.count += 1;
    prev.stars += Number(row.stars) || 0;
    reviewStats.set(id, prev);
  }

  const scored = live
    .map((shop) => {
      const stats = reviewStats.get(shop.documentId) || { count: 0, stars: 0 };
      const avg = stats.count ? stats.stars / stats.count : 0;
      const productCount = Array.isArray(shop.products) ? shop.products.length : 0;
      const openBoost = shop.opensAt && new Date(shop.opensAt).getTime() > Date.now() ? 0 : 8;
      const coverBoost = shop.cover ? 4 : 0;
      const score = productCount * 2 + stats.count * 5 + avg * 3 + openBoost + coverBoost;
      return { shop, score, avg, reviewCount: stats.count, productCount };
    })
    .sort((a, b) => b.score - a.score);

  const picked = scored.slice(0, 4);
  const stallIds = picked.map((row) => row.shop.documentId);
  const liveIds = new Set(live.map((shop) => shop.documentId));

  const pickedReviews = reviews
    .filter((row) => {
      const comment = String(row.comment || '').trim();
      if (comment.length < 8) return false;
      if ((Number(row.stars) || 0) < 4) return false;
      if (!row.shop?.documentId || !liveIds.has(row.shop.documentId)) return false;
      return reviewLooksSafe(comment);
    })
    .slice(0, 6)
    .map((row) => ({
      documentId: row.documentId,
      stars: Number(row.stars) || 0,
      comment: String(row.comment || '').trim().slice(0, 280),
      shopId: row.shop!.documentId,
      shopName: String(row.shop?.name || 'Stall'),
      campus: row.shop?.university?.name ? String(row.shop.university.name) : '',
      author:
        String((row.author as { displayName?: string; username?: string } | undefined)?.displayName || '')
          .trim()
          .slice(0, 40) || 'Student',
    }));

  const center = stallIds.length === 1;
  return {
    agentId: agent.id,
    status: 'done',
    title: stallIds.length ? 'Homepage shelf ready' : 'Homepage waiting on stalls',
    summary: stallIds.length
      ? `${agent.name} pinned ${stallIds.length} stall${stallIds.length === 1 ? '' : 's'}${center ? ' (centered)' : ''} and ${pickedReviews.length} student review${pickedReviews.length === 1 ? '' : 's'}.`
      : `${agent.name}: no live stalls yet — homepage will stay empty until stalls go live.`,
    output: {
      stallIds,
      center,
      reviewIds: pickedReviews.map((row) => row.documentId),
      reviews: pickedReviews,
      stallsMeta: picked.map((row) => ({
        documentId: row.shop.documentId,
        name: row.shop.name,
        score: row.score,
        avgStars: Number(row.avg.toFixed(1)),
        reviewCount: row.reviewCount,
        productCount: row.productCount,
      })),
      curatedAt: new Date().toISOString(),
      agent: agent.name,
    },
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
  if (/homepage|landing|curate|featured stall|campus picks/.test(t)) return 'homepage_curate';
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

function extractJsonObject(text: string) {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

/**
 * Enrich agent output with a real model when available.
 * Order: OpenAI → Gemini (free) → Groq (free) → keep heuristic draft.
 */
async function maybeLlmPolish(agentId: AgentId, userText: string, base: JobResult): Promise<JobResult> {
  const agent = agentById(agentId);
  if (!agent) return base;

  const listingMode = agentId === 'kemi' || base.output?.confirmRequired === true;
  const hit = await completeChat(
    [
      { role: 'system', content: agent.training },
      {
        role: 'user',
        content: listingMode
          ? `Seller note:\n${userText}\n\nHeuristic draft:\n${JSON.stringify(base.output)}\n\nReturn ONLY JSON with keys: name, price (whole naira int, realistic Nigerian campus price), categoryHint (short market aisle name such as Food, Drinks, Fashion, Beauty, Gadgets, Print — use Drinks for Fanta/Coke/water/malt/juice), description, unit, summary (1 short sentence). Do not invent fake brands. If seller typed a price, keep it.`
          : `User request:\n${userText}\n\nDraft system result JSON:\n${JSON.stringify(base.output)}\n\nReturn a short improved summary (2 sentences max) only as plain text.`,
      },
    ],
    { temperature: listingMode ? 0.3 : 0.4 },
  );
  if (!hit) return base;

  const content = hit.text;
  if (listingMode) {
    const parsed = extractJsonObject(content);
    if (!parsed) return { ...base, summary: content.slice(0, 280) };
    const nextPrice = Number(parsed.price);
    const price =
      Number.isFinite(nextPrice) && nextPrice >= 50 ? Math.round(nextPrice) : Number(base.output.price) || 1000;
    const name = String(parsed.name || base.output.name || 'Item').trim().slice(0, 60);
    const heuristicHint = String(base.output.categoryHint || '');
    let categoryHint = String(parsed.categoryHint || heuristicHint || 'Food').trim() || 'Food';
    // Soft-drink heuristics win over a vague LLM "Food" guess.
    if (heuristicHint === 'Drinks') categoryHint = 'Drinks';
    const description = String(parsed.description || base.output.description || '').slice(0, 280);
    const unit = String(parsed.unit || base.output.unit || '');
    const summary =
      String(parsed.summary || '').trim() ||
      `${agent.name} drafted “${name}” · ₦${price.toLocaleString('en-NG')} · ${categoryHint}. Confirm before publishing.`;
    return {
      ...base,
      summary,
      output: {
        ...base.output,
        name,
        price,
        categoryHint,
        description,
        unit,
        priceSource: `llm:${hit.provider}`,
        confirmRequired: true,
      },
    };
  }

  return { ...base, summary: content, output: { ...base.output, llmProvider: hit.provider } };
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
    case 'homepage_curate':
      result = await homepageCurate(strapi);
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
