// Where the AI settings come from: the in-app Settings page first, then environment variables (.env).
import { getSetting } from './db.js';

export function aiConfig() {
  const geminiKey = getSetting('gemini_key') || process.env.GEMINI_API_KEY || '';
  const anthropicKey = getSetting('anthropic_key') || process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || '';
  let provider = (getSetting('provider') || process.env.AI_PROVIDER || '').toLowerCase();
  if (provider === 'none') return { provider: '', geminiKey, anthropicKey };
  if (!provider) provider = anthropicKey ? 'anthropic' : geminiKey ? 'gemini' : '';
  if (provider === 'gemini' && !geminiKey) provider = '';
  if (provider === 'anthropic' && !anthropicKey) provider = '';
  return { provider, geminiKey, anthropicKey };
}
