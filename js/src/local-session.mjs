/** Discovery policy for disposable sessions. The caller owns transport and private storage. */
export const week = 7 * 24 * 60 * 60;

export function freeModel(provider, id) {
  return typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,199}$/u.test(id)
    && !id.includes('..') && (provider === 'aihorde' || provider === 'llm7' || id.endsWith(':free')
      || (['openrouter', 'kilo'].includes(provider) && id === 'openrouter/free')
      || (provider === 'kilo' && id === 'kilo-auto/free')
      || (provider === 'orcarouter' && (id === 'orcarouter/free' || id.endsWith('-free'))));
}

function eligible(provider, row) {
  if (!freeModel(provider, row?.id) || row.isFree === false) return false;
  const prices = [row.pricing?.prompt, row.pricing?.completion];
  const zero = price => price === 0 || (typeof price === 'string' && /^0(?:\.0+)?$/u.test(price));
  if (provider === 'llm7') return prices.every(zero);
  return prices.every(price => price == null || zero(price));
}

export async function discoverLocalModels({ env, providers, cache, now, request }) {
  if (env.GITHUB_ACTIONS !== undefined || env.CI !== undefined || env.ROUTER_FREE_PROVIDERS === '0') return [];
  const models = [];
  for (const provider of providers) {
    const saved = cache.get(provider);
    if (saved && Number.isSafeInteger(saved.at) && saved.at <= now && now - saved.at < week) {
      if (freeModel(provider, saved.id)) models.push({provider, id: saved.id});
      continue;
    }
    let id = null;
    try {
      const {data} = await request(provider, 'models');
      const candidates = Array.isArray(data) ? data.filter(row => eligible(provider, row)) : [];
      const model = (candidates.find(row => row.id === 'kilo-auto/free') ?? candidates.find(row => row.id === 'openrouter/free') ?? candidates.find(row => row.id === 'orcarouter/free') ?? candidates[0])?.id;
      if (model) {
        const reply = await request(provider, 'chat/completions', {
          model, messages: [{role: 'user', content: 'hi'}], ...(provider === 'aihorde' ? {max_tokens:16} : {max_tokens:1,stream:false}),
        });
        const choice = reply?.choices?.[0];
        if (!reply.error && choice?.message?.role === 'assistant'
          && (choice.message.content?.trim() || choice.message.reasoning?.trim()
            || choice.message.reasoning_content?.trim())) id = model;
      }
    } catch {
      // Unavailable. Never retry a failed probe on another model in this session.
    }
    cache.set(provider, {at: now, id});
    if (id) models.push({provider, id});
  }
  return models;
}

// A dedicated key is never shared between origins or inherited by a TUI.
const keyedGateways = [
  ['openrouter', 'https://openrouter.ai/api/v1'],
  ['anyapi', 'https://api.anyapi.ai/v1'],
  ['bazaarlink', 'https://bazaarlink.ai/api/v1'],
  ['gizmo', 'https://api.gizmoplatforms.com/api/v1'],
  ['infron', 'https://llm.onerouter.pro/v1'],
  ['kenari', 'https://kenari.id/v1'],
  ['lucidity', 'https://composite.lucidity.sh/v1'],
  ['meldport', 'https://api.meldport.com/v1'],
  ['orcarouter', 'https://api.orcarouter.ai/v1'],
  ['routeway', 'https://api.routeway.ai/v1'],
  ['tokenharbor', 'https://tokenharbor.ai/v1'],
  ['unorouter', 'https://api.unorouter.com/v1'],
  ['xkiro', 'https://api.xkiro.com/v1'],
];

export function localProviders(env, textOnly) {
  const providers = [
    {name:'kilo', base:'https://api.kilo.ai/api/gateway'},
    {name:'naga-ac', base:'https://api.naga.ac/v1'},
  ];
  for (const [name,base] of keyedGateways) {
    const key = env['ROUTER_FREE_'+name.toUpperCase()+'_KEY']?.trim();
    if (key) providers.push({name,base,key});
  }
  providers.push({name:'llm7', base:'https://api.llm7.io/v1'});
  if (textOnly) providers.push({name:'aihorde',base:'https://oai.aihorde.net/v1',key:'0000000000'});
  return providers;
}
