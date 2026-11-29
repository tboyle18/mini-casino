// The goofy side of the casino (/api/goof): the bar, the security guard, and the ways back in
// when you're too broke to play. Everything costs or pays play money from the wallet, so it
// runs here; rage, strikes, levels and sips live in the player's stats on the page.
//
// The wallet keeps this in w.rounds.goof:
//   inv     { item: count }  bar items bought and not opened yet
//   bribes  how many times you've bribed the guard (each one costs double)
//   day     the day (YYYY-MM-DD, the player's) the counters below are for
//   dishes  dish-washing shifts done that day
//   coinsAt when you last searched under the slot machines
//   shoes   the day you last sold your shoes
//
// POST { act: 'buy', item }      buy one bar item
// POST { act: 'open', item }     take one out of your inventory (equip a drink, light a candy
//                                cigarette, stick on the mustache): the page counts the sips
// POST { act: 'bribe' }          pay the guard to let you back in
// POST { act: 'earn', kind, day } dishes, coins or shoes: only when you're broke

import { note } from './play.js';

const r2 = n => Math.round(n * 100) / 100;

// Prices live here so the page can't pick its own
export const BAR = {
  'battery-acid': 25,
  sludge: 15,
  'expired-milk': 5,
  'jet-fuel': 40,
  'liquid-regret': 60,
  'pond-water': 10,
  'candy-cigs': 20,
  mustache: 100,
  'rabbit-foot': 77,
};
const BAR_NAMES = {
  'battery-acid': 'Battery Acid', sludge: 'Acidic Sludge', 'expired-milk': 'Expired Milk Shot', 'jet-fuel': 'Jet Fuel Espresso',
  'liquid-regret': 'Liquid Regret', 'pond-water': 'Pond Water Spritzer', 'candy-cigs': 'Candy Cigarettes', mustache: 'Fake Mustache',
  'rabbit-foot': '"Lucky" Rabbit\'s Foot',
};
export const BRIBE_BASE = 250;
export const BRIBE_MAX = 64000;
export const bribePrice = n => Math.min(BRIBE_MAX, BRIBE_BASE * 2 ** Math.max(0, n || 0));
export const BROKE = 1;              // under $1 you can't make the smallest bet
export const DISHES_PAY = 40, DISHES_PER_DAY = 5;
export const COINS_EVERY = 5 * 60 * 1000;
export const SHOES_PAY = 150;

const validDay = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

export function goofOf(w) {
  const g = w.rounds.goof && typeof w.rounds.goof === 'object' ? w.rounds.goof : {};
  if (!g.inv || typeof g.inv !== 'object') g.inv = {};
  w.rounds.goof = g;
  return g;
}
// What the page sees
export function goofView(w) {
  const g = w.rounds && w.rounds.goof && typeof w.rounds.goof === 'object' ? w.rounds.goof : {};
  const inv = {};
  for (const k of Object.keys(BAR)) if (g.inv && g.inv[k] > 0) inv[k] = g.inv[k];
  return {
    inv,
    bribes: g.bribes || 0,
    bribe: bribePrice(g.bribes || 0),
    day: g.day || '',            // the page counts dishes only when this is today
    dishes: g.dishes || 0,
    coinsAt: g.coinsAt || 0,
    shoes: g.shoes || '',
  };
}

export class GoofError extends Error {
  constructor(code, extra) { super(code); this.code = code; this.extra = extra || {}; }
}

/* Runs inside withWallet: changes w or throws GoofError. Returns what the page shows. */
export function goofAct(w, body, now, randInt) {
  const g = goofOf(w);
  const act = body && body.act;
  if (act === 'buy') {
    const item = body.item;
    const price = BAR[item];
    if (!price) throw new GoofError('bad_item');
    if (w.balance < price) throw new GoofError('broke', { price });
    if ((g.inv[item] || 0) >= 99) throw new GoofError('full');
    w.balance = r2(w.balance - price);
    g.inv[item] = (g.inv[item] || 0) + 1;
    note(w, -price, `Bar · ${BAR_NAMES[item]}`, now);
    return { item, price };
  }
  if (act === 'open') {
    const item = body.item;
    if (!BAR[item]) throw new GoofError('bad_item');
    if (!(g.inv[item] > 0)) throw new GoofError('none');
    g.inv[item]--;
    if (!g.inv[item]) delete g.inv[item];
    return { item };
  }
  if (act === 'bribe') {
    const price = bribePrice(g.bribes || 0);
    if (w.balance < price) throw new GoofError('broke', { price });
    w.balance = r2(w.balance - price);
    g.bribes = (g.bribes || 0) + 1;
    note(w, -price, 'Bribed security', now);
    return { price, next: bribePrice(g.bribes) };
  }
  if (act === 'earn') {
    const day = body.day;
    if (!validDay(day)) throw new GoofError('bad_day');
    if (w.balance >= BROKE) throw new GoofError('not_broke');
    if (g.day !== day) { g.day = day; g.dishes = 0; }
    let pay = 0, line = '';
    if (body.kind === 'dishes') {
      if ((g.dishes || 0) >= DISHES_PER_DAY) throw new GoofError('tired');
      g.dishes = (g.dishes || 0) + 1;
      pay = DISHES_PAY;
      line = 'Washed dishes in the kitchen';
    } else if (body.kind === 'coins') {
      const wait = (g.coinsAt || 0) + COINS_EVERY - now;
      if (wait > 0) throw new GoofError('wait', { wait });
      g.coinsAt = now;
      pay = 1 + randInt(25);
      line = 'Found under a slot machine';
    } else if (body.kind === 'shoes') {
      if (g.shoes === day) throw new GoofError('barefoot');
      g.shoes = day;
      pay = SHOES_PAY;
      line = 'Sold your shoes';
    } else throw new GoofError('bad_kind');
    w.balance = r2(w.balance + pay);
    note(w, pay, line, now);
    return { kind: body.kind, pay };
  }
  throw new GoofError('bad_act');
}
