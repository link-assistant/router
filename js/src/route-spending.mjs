import { ProtocolError } from './protocols.mjs';
import { compilePrices, cost, multipliedCost, pricedUsage, quote } from './token-budget.mjs';

const compiledPrices = new WeakMap();
const emptyPricing = compilePrices();
const subscriptions = new Set(['anthropic', 'claude', 'codex', 'gemini', 'qwen']);

function pricesFor(pricing) {
  if (!pricing || typeof pricing !== 'object') return emptyPricing;
  if (!compiledPrices.has(pricing)) {
    try { compiledPrices.set(pricing, compilePrices(pricing)); }
    catch (error) { throw new ProtocolError(`Invalid pricing configuration: ${error.message}`, 500); }
  }
  return compiledPrices.get(pricing);
}

function priceNames(model) {
  const name = typeof model === 'string' ? model.trim() : '';
  return [name, name.startsWith('models/') ? name.slice(7) : ''].filter(Boolean);
}

/** Snapshot prices only when the token store requests a dollar quote. */
export function routeSpending(core, pricing, model, candidate, estimate) {
  let rate, multiplier, listReservation;
  function quoteRoute() {
    const prices = pricesFor(pricing);
    const names = priceNames(model);
    const upstreamNames = priceNames(candidate.model);
    const catalogPrice = name => core.modelPrice?.(name);
    rate = names.map(prices).find(Boolean) ?? names.map(catalogPrice).find(Boolean)
      ?? upstreamNames.map(prices).find(Boolean) ?? upstreamNames.map(catalogPrice).find(Boolean);
    const kind = candidate.kind ?? candidate.provider_kind;
    const provider = typeof candidate.provider === 'string' ? candidate.provider : candidate.provider?.name;
    const subscription = kind === 'z.ai-coding-plan'
      || subscriptions.has(kind) && (candidate.auth_type === 'oauth' || candidate.destination_kind === 'subscription');
    multiplier = prices.providerMultiplier(provider) ?? candidate.cost_multiplier
      ?? candidate.provider?.cost_multiplier ?? (subscription ? 0 : 1);
    const list = rate ? quote(rate, estimate.input, estimate.output) : null;
    return { list, actual: list == null ? (multiplier === 0 ? 0 : null) : multipliedCost(list, multiplier) };
  }
  return {
    quote: quoteRoute,
    quoteList() {
      const { list } = quoteRoute();
      listReservation = list;
      return list;
    },
    settlement(reserved, usage) {
      const list = usage && rate ? cost(rate, pricedUsage(usage)) : 0;
      if (reserved == null) return { budgeted: true, reserved_microusd: listReservation ?? 0, actual_microusd: list };
      return { budgeted: true, reserved_microusd: reserved, list_microusd: list, actual_microusd: multipliedCost(list, multiplier) };
    },
  };
}
