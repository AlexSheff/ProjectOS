import {assertSafeExternalHttpsUrl} from './crypto';

export type AIProviderId = 'openai' | 'anthropic' | 'gemini' | 'openrouter' | 'custom';

export interface ServerAiSecret {
  provider: AIProviderId;
  model: string;
  customEndpoint?: string;
  apiKey: string;
}

export async function generatePlatformVariantWithAi(
  secret: ServerAiSecret,
  input: {
    platform: string;
    sourceTitle: string;
    sourceBody: string;
    hashtags: string[];
    ctaText: string;
    ctaUrl: string;
    toneInstruction: string;
  }
): Promise<{title: string; body: string; hashtags: string[]; provider: string}> {
  const safeTitle = input.sourceTitle.slice(0, 180);
  const safeBody = input.sourceBody.slice(0, 20000);
  const safeTone = input.toneInstruction.slice(0, 400);

  const prompt = [
    `Adapt the following user-approved content strictly for platform "${input.platform}".`,
    `Instruction: ${safeTone || 'Preserve facts without exaggeration.'}`,
    'Respond ONLY with raw valid JSON matching schema: {"title": string, "body": string, "hashtags": string[]}.',
    `Source Title: ${safeTitle}`,
    `Source Body: ${safeBody}`,
    `CTA: ${input.ctaText.slice(0, 80)} ${input.ctaUrl.slice(0, 500)}`.trim(),
    `Existing hashtags: ${input.hashtags.slice(0, 10).join(', ')}`,
  ].join('\n\n');

  let rawText = '';

  if (secret.provider === 'gemini') {
    const model = encodeURIComponent(secret.model || 'gemini-2.5-flash');
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      secret.apiKey
    )}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        contents: [{role: 'user', parts: [{text: prompt}]}],
        generationConfig: {responseMimeType: 'application/json'},
      }),
    });
    const json = (await res.json()) as {
      candidates?: Array<{content?: {parts?: Array<{text?: string}>}}>;
      error?: {message?: string};
    };
    if (!res.ok) {
      throw new Error(json.error?.message || `Gemini API failed (${res.status})`);
    }
    rawText = json.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } else if (secret.provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': secret.apiKey,
        'anthropic-version': '2023-06-01',
        'content-type': 'application/json',
      },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model: secret.model || 'claude-3-5-sonnet-latest',
        max_tokens: 1200,
        messages: [{role: 'user', content: prompt}],
      }),
    });
    const json = (await res.json()) as {
      content?: Array<{text?: string}>;
      error?: {message?: string};
    };
    if (!res.ok) {
      throw new Error(json.error?.message || `Anthropic API failed (${res.status})`);
    }
    rawText = json.content?.[0]?.text || '';
  } else {
    let endpoint = 'https://api.openai.com/v1/chat/completions';
    if (secret.provider === 'openrouter') {
      endpoint = 'https://openrouter.ai/api/v1/chat/completions';
    } else if (secret.provider === 'custom') {
      if (!secret.customEndpoint) {
        throw new Error('Custom provider endpoint is required.');
      }
      endpoint = assertSafeExternalHttpsUrl(secret.customEndpoint).toString();
    }
    const res = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(45_000),
      headers: {
        Authorization: `Bearer ${secret.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: secret.model || 'gpt-4o-mini',
        messages: [{role: 'user', content: prompt}],
        response_format: {type: 'json_object'},
      }),
    });
    const json = (await res.json()) as {
      choices?: Array<{message?: {content?: string}}>;
      error?: {message?: string};
    };
    if (!res.ok) {
      throw new Error(json.error?.message || `AI endpoint failed (${res.status})`);
    }
    rawText = json.choices?.[0]?.message?.content || '';
  }

  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  const parsed = JSON.parse(cleaned) as {
    title?: string;
    body?: string;
    hashtags?: string[];
  };
  return {
    title: String(parsed.title || safeTitle).slice(0, 180),
    body: String(parsed.body || safeBody).slice(0, 20000),
    hashtags: Array.isArray(parsed.hashtags)
      ? parsed.hashtags.map(String).slice(0, 10)
      : input.hashtags.slice(0, 10),
    provider: `${secret.provider}:${secret.model}`,
  };
}
