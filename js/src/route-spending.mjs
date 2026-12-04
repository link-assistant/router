import { ProtocolError } from './protocols.mjs';
import { compilePrices, cost, microusdToUsd, multipliedCost, pricedUsage, quote } from './token-budget.mjs';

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

/** Use one price snapshot for admission, settlement and the client receipt. */
export function routeSpending(core, pricing, model, candidate, estimate) {
  let rate, multiplier, listReservation;
  function snapshot() {
    if (multiplier !== undefined) return;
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
  }
  function quoteRoute() {
    snapshot();
    const list = rate ? quote(rate, estimate.input, estimate.output) : null;
    return { list, actual: list == null ? (multiplier === 0 ? 0 : null) : multipliedCost(list, multiplier) };
  }
  function amounts(usage) {
    snapshot();
    const list = usage && rate ? cost(rate, pricedUsage(usage)) : 0;
    return { list_microusd: list, actual_microusd: multipliedCost(list, multiplier) };
  }
  return {
    quote: quoteRoute,
    get priced() { snapshot(); return rate != null; },
    quoteList() {
      const { list } = quoteRoute();
      listReservation = list;
      return list;
    },
    settlement(reserved, usage) {
      const charge = amounts(usage);
      if (reserved == null) return { budgeted: true, reserved_microusd: listReservation ?? 0, actual_microusd: charge.list_microusd };
      return { budgeted: true, reserved_microusd: reserved, ...charge };
    },
    receipt(usage, basis, settlement) {
      if (!usage?.reported) return undefined;
      snapshot();
      if (!rate) return undefined;
      const charge = settlement ?? amounts(usage);
      return microusdToUsd(basis === 'actual' ? charge.actual_microusd : charge.list_microusd ?? charge.actual_microusd);
    },
  };
}
