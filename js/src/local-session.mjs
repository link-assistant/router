/** Discovery policy for disposable sessions. The caller owns transport and private storage. */
import {createHash} from 'node:crypto';

export const week = 7 * 24 * 60 * 60;

export function freeModel(provider, id) {
  return typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,199}$/u.test(id)
    && !id.includes('..') && (['aihorde','llm7','kilocode','gonkabroker'].includes(provider) || id.endsWith(':free')
      || (['openrouter', 'kilo'].includes(provider) && id === 'openrouter/free')
      || (provider === 'kilo' && id === 'kilo-auto/free')
      || (provider === 'mixlayer' && id.endsWith('-free'))
      || (provider === 'orcarouter' && (id === 'orcarouter/free' || id.endsWith('-free'))));
}

function eligible(provider, row) {
  if (!freeModel(provider, row?.id) || row.isFree === false || row.is_free === false) return false;
  const prices = [row.pricing?.prompt, row.pricing?.completion];
  const zero = price => price === 0 || (typeof price === 'string' && /^0(?:\.0+)?$/u.test(price));
  if (['llm7','gonkabroker'].includes(provider) && !prices.every(zero)) return false;
  if (provider === 'kilocode' && !freeModel('kilo',row.id)
    && !(row.isFree === true && prices.every(zero))) return false;
  prices.push(row.pricing?.request, row.pricing?.input, row.pricing?.output);
  return prices.every(price => price == null || zero(price));
}

function rank(id) {
  if (id === 'kilo-auto/free') return 0;
  if (id === 'openrouter/free' || id === 'orcarouter/free') return 1;
  return 2;
}

// Slash-free selectors work in Gemini paths. Keep the existing default alias.
export function localSelector(provider, id, index) {
  if (index === 0) return provider+'-free';
  const slug = id.replace(/:free$/u,'').replace(/[^a-zA-Z0-9-]/gu,'-').slice(0,48);
  return provider+'-free-'+slug+'-'+createHash('sha256').update(id).digest('hex').slice(0,12);
}

async function probeCatalog(provider, request) {
  const ids = [];
  let data;
  try { ({data} = await request(provider, 'models')); } catch { return ids; }
  if (!Array.isArray(data)) return ids;
  const candidates = new Set(), excluded = new Set();
  for (const row of data) {
    if (eligible(provider, row)) candidates.add(row.id);
    else if (typeof row?.id === 'string') excluded.add(row.id);
  }
  for (const model of [...candidates].sort((a,b) => rank(a)-rank(b))) {
    if (excluded.has(model)) continue;
    try {
      const reply = await request(provider, 'chat/completions', {
        model, messages: [{role: 'user', content: 'hi'}], ...(provider === 'aihorde' ? {max_tokens:16} : {max_tokens:1,stream:false}),
      });
      const message = reply?.choices?.[0]?.message;
      if (reply?.error == null && message?.role === 'assistant'
        && [message.content,message.reasoning,message.reasoning_content]
          .some(value => typeof value === 'string' && value.trim())) ids.push(model);
    } catch (error) {
      // A model-specific refusal need not hide its siblings. Respect provider limits.
      if (![400,403,404,422].includes(error?.status)) break;
    }
  }
  return ids;
}

export async function discoverLocalModels({ env, providers, cache, now, request }) {
  if (env.GITHUB_ACTIONS !== undefined || env.CI !== undefined || env.ROUTER_FREE_PROVIDERS === '0') return [];
  const models = [];
  for (const provider of new Set(providers)) {
    const saved = cache.get(provider);
    let ids;
    if (saved && Number.isSafeInteger(saved.at) && saved.at <= now && now - saved.at < week) {
      ids = Array.isArray(saved.ids) ? saved.ids : [saved.id];
    } else {
      ids = await probeCatalog(provider, request);
      cache.set(provider, {at: now, id: ids[0] ?? null, ids});
    }
    for (const id of new Set(ids)) if (freeModel(provider, id)) models.push({provider, id});
  }
  return models;
}

// A dedicated key is never shared between origins or inherited by a TUI.
const keyedGateways = [
  ['openrouter', 'https://openrouter.ai/api/v1'],
  ['anyapi', 'https://api.anyapi.ai/v1'],
  ['bazaarlink', 'https://bazaarlink.ai/api/v1'],
  ['gizmo', 'https://api.gizmoplatforms.com/api/v1'],
  ['gonkabroker', 'https://proxy.gonkabroker.com/v1'],
  ['infron', 'https://llm.onerouter.pro/v1'],
  ['kenari', 'https://kenari.id/v1'],
  ['lucidity', 'https://composite.lucidity.sh/v1'],
  ['meldport', 'https://api.meldport.com/v1'],
  ['mixlayer', 'https://mixlayer.ai/v1'],
  ['numes', 'https://api.numes.ai/api/v1'],
  ['orcarouter', 'https://api.orcarouter.ai/v1'],
  ['routeway', 'https://api.routeway.ai/v1'],
  ['tokenharbor', 'https://tokenharbor.ai/v1'],
  ['unorouter', 'https://api.unorouter.com/v1'],
  ['xkiro', 'https://api.xkiro.com/v1'],
];

export function localProviders(env, textOnly) {
  const providers = [
    {name:'kilo', base:'https://api.kilo.ai/api/gateway'},
    {name:'kilocode', base:'https://api.kilo.ai/api/openrouter', key:'anonymous'},
    {name:'naga-ac', base:'https://api.naga.ac/v1',key:env.ROUTER_FREE_NAGAAI_KEY?.trim() || undefined},
  ];
  for (const [name,base] of keyedGateways) {
    const key = env['ROUTER_FREE_'+name.toUpperCase()+'_KEY']?.trim();
    if (key) providers.push({name,base,key});
  }
  providers.push({name:'llm7', base:'https://api.llm7.io/v1'});
  if (textOnly) providers.push({name:'aihorde',base:'https://oai.aihorde.net/v1',key:'0000000000'});
  return providers;
}
