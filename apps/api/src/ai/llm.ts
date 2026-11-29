/**
 * LLM provider chain for Oja agents:
 *   1. OpenAI  (OPENAI_API_KEY) — preferred when funded
 *   2. Gemini  (GEMINI_API_KEY) — free AI Studio tier
 *   3. Groq    (GROQ_API_KEY)   — free plan
 * Falls through silently when a key is missing or the call fails (no credits, rate limit, etc.).
 */

export type LlmMessage = { role: 'system' | 'user'; content: string };

export type LlmResult = {
  text: string;
  provider: 'openai' | 'gemini' | 'groq';
};

function env(name: string) {
  return String(process.env[name] || '').trim();
}

async function callOpenAI(messages: LlmMessage[], temperature: number): Promise<LlmResult | null> {
  const key = env('OPENAI_API_KEY');
  if (!key) return null;
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env('OJA_AI_MODEL') || 'gpt-4o-mini',
        temperature,
        messages,
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content?.trim();
    return text ? { text, provider: 'openai' } : null;
  } catch {
    return null;
  }
}

async function callGemini(messages: LlmMessage[], temperature: number): Promise<LlmResult | null> {
  const key = env('GEMINI_API_KEY');
  if (!key) return null;
  const system = messages.find((m) => m.role === 'system')?.content || '';
  const user = messages
    .filter((m) => m.role === 'user')
    .map((m) => m.content)
    .join('\n\n');
  const model = env('GEMINI_MODEL') || 'gemini-2.0-flash';
  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: system ? { parts: [{ text: system }] } : undefined,
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature },
        }),
      },
    );
    if (!res.ok) return null;
    const json = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const text = json.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('').trim();
    return text ? { text, provider: 'gemini' } : null;
  } catch {
    return null;
  }
}

async function callGroq(messages: LlmMessage[], temperature: number): Promise<LlmResult | null> {
  const key = env('GROQ_API_KEY');
  if (!key) return null;
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: env('GROQ_MODEL') || 'llama-3.3-70b-versatile',
        temperature,
        messages,
      }),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { choices?: { message?: { content?: string } }[] };
    const text = json.choices?.[0]?.message?.content?.trim();
    return text ? { text, provider: 'groq' } : null;
  } catch {
    return null;
  }
}

/** Prefer OpenAI when funded; otherwise free Gemini, then Groq. */
export async function completeChat(
  messages: LlmMessage[],
  opts?: { temperature?: number },
): Promise<LlmResult | null> {
  const temperature = opts?.temperature ?? 0.4;
  const preferred = (env('OJA_AI_PROVIDER') || 'auto').toLowerCase();

  const order: Array<() => Promise<LlmResult | null>> =
    preferred === 'gemini'
      ? [() => callGemini(messages, temperature), () => callOpenAI(messages, temperature), () => callGroq(messages, temperature)]
      : preferred === 'groq'
        ? [() => callGroq(messages, temperature), () => callOpenAI(messages, temperature), () => callGemini(messages, temperature)]
        : preferred === 'openai'
          ? [() => callOpenAI(messages, temperature), () => callGemini(messages, temperature), () => callGroq(messages, temperature)]
          : [() => callOpenAI(messages, temperature), () => callGemini(messages, temperature), () => callGroq(messages, temperature)];

  for (const run of order) {
    const hit = await run();
    if (hit) return hit;
  }
  return null;
}

export function llmProvidersConfigured() {
  return {
    openai: !!env('OPENAI_API_KEY'),
    gemini: !!env('GEMINI_API_KEY'),
    groq: !!env('GROQ_API_KEY'),
  };
}
