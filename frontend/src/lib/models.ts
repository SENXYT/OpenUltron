/**
 * Every AI the tablet can use and the name of every model, in one place.
 * A provider dropped a model or has a better one? Change it here, nowhere else.
 *
 * text:   for questions, tried in this order
 * smart:  the same for questions that need thought (lib/mind.ts), with smartMore instead of more
 * sees:   for questions with a picture
 * drives: can steer other apps (Pilot). Only models that did it reliably in a test: the light ones
 *         tap at random. No entry means the AI never drives, until it passes the test in
 *         Settings, Pilot (pilotTest.ts) on this tablet.
 * more:   what this provider needs in the request. tune: the same for one model.
 *
 * Groq, checked 2026-12-29 in console.groq.com/docs (models, rate-limits, reasoning, vision): the free plan
 * gives each of these models 10 requests a minute, 100 a day and 8,000 tokens a minute.
 * The others were checked 2026-12-21, their drivers tested 2026-12-22 by the original project.
 */
export type Provider = 'google' | 'nvidia' | 'openrouter' | 'groq' | 'claude' | 'openai';

export type Cloud = {
  name: string;
  base: string;
  text: string[];
  smart?: string[];
  smartMore?: object;
  sees: string[];
  drives?: string[];
  more: object;
  tune?: Record<string, object>;
  smartTune?: Record<string, object>;
};

export const CLOUDS: Record<Provider, Cloud> = {
  google: {
    name: 'Google',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    text: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
    smart: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], // flash: only about 20 free requests a day, so not for small talk
    smartMore: { reasoning_effort: 'medium', max_tokens: 5000 },
    sees: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'],
    drives: ['gemini-3.8-flash', 'gemini-3.5-flash-lite'], // lite: when flash is overloaded (issue #312)
    more: { reasoning_effort: 'low', max_tokens: 2000 }, // it can't stop thinking, and that counts as length
  },
  nvidia: {
    name: 'NVIDIA',
    base: 'https://integrate.api.nvidia.com/v1',
    text: ['nvidia/nemotron-3.5-lightning-30b-a3b'],
    smart: ['nvidia/nemotron-3.5-super-vl-120b-a12b', 'nvidia/nemotron-3.5-lightning-30b-a3b'],
    sees: ['nvidia/nemotron-3-nano-omni-30b-a3b-reasoning', 'nvidia/nemotron-3.5-super-vl-120b-a12b'],
    drives: ['nvidia/nemotron-3.5-super-vl-120b-a12b'],
    more: { reasoning_effort: 'none' }, // answer now instead of thinking silently first
  },
  openrouter: {
    name: 'OpenRouter',
    base: 'https://openrouter.ai/api/v1',
    text: ['nvidia/nemotron-3.5-lightning:free', 'z-ai/glm-5.3:free'],
    smart: ['z-ai/glm-5.3:free', 'nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free'],
    sees: ['google/gemma-4-26b-a4b-it:free', 'google/gemma-4-31b-it:free', 'nvidia/nemotron-3.5-super-vl:free'],
    drives: ['nvidia/nemotron-3.5-super-vl:free', 'z-ai/glm-5.3:free'],
    more: { reasoning_effort: 'none' },
  },
  groq: {
    name: 'Groq',
    base: 'https://api.groq.com/openai/v1',
    text: ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'],
    sees: ['qwen/qwen3.8-27b'],
    smartMore: { max_tokens: 2500 },
    smartTune: { 'openai/gpt-oss-120b': { reasoning_effort: 'medium' }, 'openai/gpt-oss-20b': { reasoning_effort: 'medium' } },
    more: { max_tokens: 1200 }, // thinking counts, and so does the whole of it towards 8,000 tokens a minute
    tune: {
      'openai/gpt-oss-120b': { reasoning_effort: 'low', include_reasoning: false },
      'openai/gpt-oss-20b': { reasoning_effort: 'low', include_reasoning: false },
      'qwen/qwen3.8-27b': { reasoning_effort: 'none' },
    },
  },
  claude: {
    name: 'Claude',
    base: 'https://api.anthropic.com/v1',
    text: ['claude-haiku-5-5'],
    sees: ['claude-haiku-5-5'],
    more: {},
  },
  openai: {
    name: 'OpenAI',
    base: 'https://api.openai.com/v1',
    text: ['gpt-6-luna'],
    sees: ['gpt-6-luna'],
    more: { reasoning_effort: 'none' },
  },
};

/** The free ones. Claude and OpenAI cost money and answer only after you switch one on. */
export const FREE: Provider[] = ['google', 'nvidia', 'openrouter', 'groq'];

/** Who answers first, as it comes. You can change it in Settings, AI and keys. */
export type Brain = Provider | 'gemma';
export const ORDER: Brain[] = [...FREE, 'gemma'];

/** Your order, without anything unknown or double, and with whatever is new at its usual place at the end. */
export function orderOf(saved: readonly string[] | undefined): Brain[] {
  const mine = [...new Set(saved ?? [])].filter((b): b is Brain => (ORDER as string[]).includes(b));
  return [...mine, ...ORDER.filter((b) => !mine.includes(b))];
}
