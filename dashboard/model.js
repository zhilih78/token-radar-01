// Token Radar's shared model: ONE implementation, used by main.ts (Node) and by the
// dashboard (browser). lib/model.ts imports this file; dashboard/index.html loads it
// before app.js. A protocol is scored by one function from the snapshot's own figures
// only: TVL (log-compressed, so size has diminishing returns), 7-day TVL growth
// (tanh, so a spike cannot run away with the ranking), time running with no token
// (steeper maturity curve), and chain breadth. No protocol name is ever special-cased.
//
//   base      = BASE_MULTIPLE x REF x (tvl_usd / REF) ^ TVL_POWER
//   growth    = 1 + GROWTH_SENSITIVITY x tanh(clamp(change_7d, -80, 300) / 50)
//   maturity  = 0.30 + 0.70 x min(age_days, 1460) / 1460   (age unknown: 365)
//   chains    = 1 + 0.03 x min(max(chains - 1, 0), 9)
//   implied   = max(1, round(base x growth x maturity x chains))
//
// A protocol is pre-token when the snapshot records no token at all (no market cap,
// no CoinGecko id, no symbol). The board may rank a pre-token protocol only when it is
// not a wrapped, staked or bridged product of another protocol: the same exclusion the
// watchlist itself uses (category, name words, exchange prefixes, version markers).
// The watchlist itself is always covered in full; these rules only shape the early rows.

var MODEL = {
  base_multiple: 0.25,
  tvl_power: 0.7,
  tvl_reference_usd: 1000000,
  growth_sensitivity: 0.9,
  growth_floor: -80,
  growth_cap: 300,
  growth_scale: 50,
  maturity_floor: 0.3,
  maturity_range: 0.7,
  maturity_days: 1460,
  unknown_age_days: 365,
  chain_bonus: 0.03,
  chain_bonus_steps: 9,
};

var MODEL_VERSION = 'radar-2';

var DAY_MS = 86400000;

/** A finite number, else `fallback`. */
function finite(value, fallback) {
  return typeof value === 'number' && isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
function ageDays(asOf, listedAt) {
  if (listedAt === null || listedAt === undefined) return null;
  var a = Date.parse(asOf + 'T00:00:00Z');
  var b = Date.parse(listedAt + 'T00:00:00Z');
  if (!isFinite(a) || !isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The implied value from the raw figures, so the page can recompute a row without the snapshot. */
function impliedFromFigures(tvlUsd, change7d, ageDaysValue, chainCount, model) {
  var m = model || MODEL;
  var base = m.base_multiple * m.tvl_reference_usd * Math.pow(Math.max(tvlUsd, 1) / m.tvl_reference_usd, m.tvl_power);
  var rawGrowth = finite(change7d, 0);
  var growthPct = Math.min(m.growth_cap, Math.max(m.growth_floor, rawGrowth));
  var growthMult = 1 + m.growth_sensitivity * Math.tanh(growthPct / m.growth_scale);
  var age = ageDaysValue === null || ageDaysValue === undefined ? m.unknown_age_days : ageDaysValue;
  var maturityMult = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
  var chainMult = 1 + m.chain_bonus * Math.min(Math.max(chainCount - 1, 0), m.chain_bonus_steps);
  var implied = Math.max(1, Math.round(base * growthMult * maturityMult * chainMult));
  return { implied: implied, base: Math.round(base), growthPct: growthPct, growthMult: growthMult, maturityMult: maturityMult, chainMult: chainMult, age: ageDaysValue };
}

/** The three multipliers and the implied value one protocol gets under `model`. */
function impliedValue(protocol, asOf, model) {
  var age = ageDays(asOf, protocol.listed_at);
  var chains = Array.isArray(protocol.chains) ? protocol.chains.length : 0;
  return impliedFromFigures(protocol.tvl_usd, protocol.change_7d, age, chains, model);
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
var VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of another protocol, not a launch of their own. */
var EXCLUDED_CATEGORIES = ['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX'];

/** Exchange names: a protocol whose name begins with one is that exchange's product. */
var EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** Whether a protocol records no token at all. */
function isPreToken(p) {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol is one the board may rank: pre-token, and not a wrapped, staked or bridged product. */
function isRankable(p) {
  if (!isPreToken(p)) return false;
  if (EXCLUDED_CATEGORIES.indexOf(p.category) >= 0) return false;
  if (VERSIONED.test(p.name)) return false;
  if (/\b(wrapped|staked|staking)\b/i.test(p.name)) return false;
  for (var i = 0; i < EXCHANGE_PREFIXES.length; i++) {
    if (p.name.indexOf(EXCHANGE_PREFIXES[i]) === 0) return false;
  }
  return true;
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
function stepText(step) {
  var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
  if (s.length > 600) s = s.slice(0, 596) + '...';
  if (s.length < 20) s = s + ' Hold the position and check the protocol\'s own page.';
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p) {
  return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain';
}

/** A second chain when the protocol runs on more than one, else null. */
function secondChainOf(p) {
  return p.chains && p.chains.length > 1 ? p.chains[1] : null;
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p) {
  if (p.tvl_usd >= 5000000000) return 250;
  if (p.tvl_usd >= 1000000000) return 150;
  if (p.tvl_usd >= 100000000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age) {
  if (age === null || age === undefined) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category group a protocol's farm plan follows, from its DefiLlama category. */
function farmGroup(p) {
  var c = (p.category || '').toLowerCase();
  if (c.indexOf('lend') >= 0 || c.indexOf('cdp') >= 0 || c.indexOf('collateral') >= 0) return 'lending';
  if (c.indexOf('perpetual') >= 0 || c.indexOf('derivative') >= 0 || c.indexOf('options') >= 0) return 'perps';
  if (c.indexOf('dex') >= 0 || c.indexOf('yield') >= 0 || c.indexOf('leveraged farm') >= 0 || c.indexOf('amm') >= 0) return 'dex';
  if (c.indexOf('stable') >= 0) return 'stable';
  if (c.indexOf('rwa') >= 0) return 'rwa';
  if (c.indexOf('insurance') >= 0) return 'insurance';
  if (c.indexOf('prediction') >= 0) return 'prediction';
  if (c.indexOf('curator') >= 0 || c.indexOf('allocator') >= 0 || c.indexOf('vault') >= 0) return 'vault';
  if (c.indexOf('bridge') >= 0) return 'bridge';
  if (c.indexOf('staking') >= 0 || c.indexOf('restak') >= 0) return 'staking';
  return 'generic';
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. Steps 2, 3 and 4
 * follow the protocol's category, so a lending farm, a DEX farm and a perps farm read
 * differently; steps 1, 5 and 6 are the same safety procedure for every protocol. The plan
 * is derived from the protocol's own record (category, chains, TVL, age), never from a
 * hand-written list of names.
 */
function farmSteps(p, age) {
  var chain = chainOf(p);
  var second = secondChainOf(p);
  var capital = capitalFor(p);
  var hold = holdDaysFor(age);
  var gas = capital >= 150 ? 8 : 4;
  var name = p.name;
  var group = farmGroup(p);
  var secondAction;
  var weeklyAction;
  var followAction;
  if (group === 'lending') {
    secondAction = 'Supply $' + capital + ' of USDC to ' + name + ' on ' + chain + ' and keep the supply open.';
    weeklyAction = 'Borrow a small amount against the supply, then repay it the same week, so the account shows both sides of the market.';
    followAction = second
      ? 'Repeat the supply on ' + second + ' with half the capital, so the position is counted on two chains.'
      : 'Add a second supplied asset of the same size, so the position is counted on two markets.';
  } else if (group === 'dex') {
    secondAction = 'Provide $' + capital + ' of liquidity to ' + name + '\'s main pool on ' + chain + ' and keep the position open.';
    weeklyAction = 'Claim the trading fees the pool earned and add them back to the same pool.';
    followAction = second
      ? 'Open a second, smaller position in another pool on ' + second + ' and rebalance it weekly.'
      : 'Move a quarter of the position into the pool\'s second pair and rebalance it weekly.';
  } else if (group === 'perps') {
    secondAction = 'Deposit $' + capital + ' of USDC as margin on ' + name + ' and open one small hedge.';
    weeklyAction = 'Close the hedge, take the small profit or loss, and open a fresh one at the same size.';
    followAction = 'Keep the margin above the liquidation line at all times and never raise the size in one jump.';
  } else if (group === 'stable') {
    secondAction = 'Mint or deposit $' + capital + ' of the stable asset through ' + name + ' on ' + chain + '.';
    weeklyAction = 'Use the stable asset for one payment or swap each week, then top the balance back up.';
    followAction = second
      ? 'Hold the same stable balance on ' + second + ' so the account is active on two chains.'
      : 'Keep the balance above $' + capital + ' for the whole qualifying window.';
  } else if (group === 'rwa') {
    secondAction = 'Mint $' + capital + ' of the protocol\'s yield asset on ' + chain + ' and hold it.';
    weeklyAction = 'Reinvest the yield the asset paid out instead of withdrawing it.';
    followAction = 'Check the asset\'s backing report once a month and keep the holding if it still matches.';
  } else if (group === 'insurance') {
    secondAction = 'Buy $' + capital + ' of cover from ' + name + ' on ' + chain + ' and keep the policy.';
    weeklyAction = 'Check the policy\'s active cover and the protocol\'s claims page once a week.';
    followAction = 'Extend the cover before it lapses so the account never shows a gap in protection.';
  } else if (group === 'prediction') {
    secondAction = 'Fund $' + capital + ' and place one market position on ' + name + '.';
    weeklyAction = 'Settle the position when the market closes and place a fresh one on a different outcome.';
    followAction = 'Keep every position the same size so no single market decides the record.';
  } else if (group === 'vault') {
    secondAction = 'Deposit $' + capital + ' into a ' + name + ' vault on ' + chain + ' and keep the shares.';
    weeklyAction = 'Check how the vault rebalanced this week and leave the shares untouched unless it changed strategy.';
    followAction = 'Compare the vault\'s return with holding the assets directly and note the difference in the log.';
  } else if (group === 'bridge') {
    secondAction = 'Bridge $' + capital + ' of USDC to ' + chain + ' through ' + name + ' and use the bridged funds in its app.';
    weeklyAction = 'Bridge a small amount back and forth once a week so the route stays active.';
    followAction = 'Use the bridged funds in the destination app instead of leaving them idle in the wallet.';
  } else if (group === 'staking') {
    secondAction = 'Stake $' + capital + ' of the chain\'s staking asset through ' + name + ' and keep the receipt.';
    weeklyAction = 'Restake the rewards the position earned instead of withdrawing them.';
    followAction = 'Keep the stake above the minimum the protocol publishes for its rewards.';
  } else {
    secondAction = 'Deposit $' + capital + ' of USDC into ' + name + ' on ' + chain + ' and keep the position open.';
    weeklyAction = 'Make one qualifying action each week, such as a deposit, a borrow, a swap or a vote.';
    followAction = 'Use the protocol\'s second feature once, such as its vote or its referral page, and note the result.';
  }
  return [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: secondAction, cost: '$' + capital + ' of capital and about $' + gas + ' of gas', time: '15 minutes to set up' },
    { text: weeklyAction, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: followAction + ' Hold the position for at least ' + hold + ' days so the activity is counted in more than one snapshot.', cost: 'the $' + capital + ' stays in the position', time: hold + ' days' },
    { text: 'Before you withdraw, open the protocol\'s own points or rewards page and claim only from the link it publishes.', cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
  ].map(stepText);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    MODEL: MODEL,
    MODEL_VERSION: MODEL_VERSION,
    ageDays: ageDays,
    impliedFromFigures: impliedFromFigures,
    impliedValue: impliedValue,
    isPreToken: isPreToken,
    isRankable: isRankable,
    farmSteps: farmSteps,
    stepText: stepText,
    farmGroup: farmGroup,
  };
}
