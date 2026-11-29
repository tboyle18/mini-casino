// Mini Casino API on Cloudflare Workers.
//
// Everything outside /api/* is the static site (served from ./dist).
//   /api/auth/*  same-origin proxy to Neon Auth (Managed Better Auth), so the
//                session cookie belongs to this site and Safari doesn't block it
//   /api/me      who is signed in
//   /api/guest   POST starts a guest account: no email, just a cookie on this device
//   /api/save    the signed-in player's stats and roulette history, stored in Neon
//                Postgres (table: saves)
//   /api/wallet  the signed-in player's wallet: balance, statement, rounds in progress
//   /api/play    every bet: the server deals, decides and pays (src/play.js), and the
//                money lives in the wallets table (src/wallet.js)
//   /api/daily   claims the signed-in player's $1,000 daily bonus, once per calendar day
//   /api/leaderboard  this week's net winnings, or everyone's balance
//   /api/account/delete  delete your account, wallet and save (POST, confirm: 'DELETE')
//   /api/ads     rewarded ads (src/ads.js): GET the provider and limits, POST /offer and
//                /claim to pay back a loss after an ad. Off until ADS_PROVIDER is set.
//   /api/goof    the bar, bribing security, and money when you're broke (src/goof.js)
//   /api/feed    recent big wins across everyone, for the home screen's ticker
//   /api/rooms   multiplayer blackjack: POST creates a room, /api/rooms/{code} says
//                whether it exists, /api/rooms/{code}/ws connects to it. Each room
//                is a Durable Object (src/room.js).

import { cleanName } from './names.js';
import { neon } from '@neondatabase/serverless';
import { makeCode } from './rules.js';
import { TableRoom } from './room.js';
import { play, roundsView, PlayError } from './play.js';
import { loadWallet, withWallet, leaderboard, recentWins, rollWeek, DAILY_BONUS } from './wallet.js';
import { note } from './play.js';
import { adsConfig, adOffer, adClaim, undosLeft } from './ads.js';
import { isAdmin, adminStats } from './admin.js';
import { goofAct, goofView, GoofError } from './goof.js';

export { TableRoom };

// Email and password only: the sign-in routes the page may reach through this proxy
const AUTH_ROUTES = new Set(['/sign-up/email', '/sign-in/email', '/sign-out', '/get-session', '/change-password']);
const MAX_SAVE_BYTES = 256 * 1024;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      if (url.pathname.startsWith('/api/auth/')) return await proxyAuth(request, env, url);
      if (url.pathname === '/api/me') return await me(request, env, url);
      if (url.pathname === '/api/account/delete') return await deleteAccount(request, env, url);
      if (url.pathname === '/api/guest') return await guestRoute(request, env, url);
      if (url.pathname === '/api/save') return await save(request, env, url);
      if (url.pathname === '/api/daily') return await daily(request, env, url);
      if (url.pathname === '/api/wallet') return await walletRoute(request, env, url);
      if (url.pathname === '/api/play') return await playRoute(request, env, url);
      if (url.pathname === '/api/leaderboard') return await boardRoute(request, env, url);
      if (url.pathname === '/api/ads' || url.pathname.startsWith('/api/ads/')) return await adsRoute(request, env, url);
      if (url.pathname === '/api/feed') return await feedRoute(request, env, url);
      if (url.pathname === '/api/goof') return await goofRoute(request, env, url);
      if (url.pathname === '/api/admin') return await adminRoute(request, env, url);
      if (url.pathname === '/api/rooms') return await createRoom(request, env, url);
      const room = url.pathname.match(/^\/api\/rooms\/([a-z0-9]{4,12})(\/ws)?$/);
      if (room) return await roomRoute(request, env, url, room[1], !!room[2]);
      return json({ error: 'not_found' }, 404);
    } catch (err) {
      console.error('api error', url.pathname, err && err.stack ? err.stack : err);
      return json({ error: 'server_error' }, 500);
    }
  },
};

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
}

const authBase = env => env.NEON_AUTH_BASE_URL.replace(/\/+$/, '');

/* ---------- Auth proxy ---------- */
async function proxyAuth(request, env, url) {
  const route = url.pathname.slice('/api/auth'.length);
  if (!AUTH_ROUTES.has(route)) return json({ error: 'not_found' }, 404);
  if (request.method !== 'GET' && !sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);

  const headers = new Headers({ origin: url.origin, accept: 'application/json' });
  for (const name of ['content-type', 'cookie', 'user-agent']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const hasBody = request.method !== 'GET' && request.method !== 'HEAD';
  const upstream = await fetch(authBase(env) + route + url.search, {
    method: request.method,
    headers,
    body: hasBody ? await request.arrayBuffer() : undefined,
    redirect: 'manual',
  });

  const out = new Headers({ 'cache-control': 'no-store' });
  const type = upstream.headers.get('content-type');
  if (type) out.set('content-type', type);
  for (const cookie of upstream.headers.getSetCookie()) {
    // Keep the cookie on this site: drop any upstream Domain and use Lax, since
    // every request that needs it now comes from this origin.
    out.append('set-cookie', cookie.replace(/;\s*domain=[^;]*/gi, '').replace(/;\s*samesite=none/gi, '; SameSite=Lax'));
  }
  const guest = await guestUser(request, env, url);
  if (!guest || !upstream.ok || route === '/get-session') return new Response(upstream.body, { status: upstream.status, headers: out });

  // A guest who signs up, in or out stops being a guest. Signing up keeps their chips.
  const text = await upstream.text();
  if (route === '/sign-up/email') {
    const d = (() => { try { return JSON.parse(text); } catch (e) { return null; } })();
    const id = d && d.user && typeof d.user.id === 'string' ? d.user.id : null;
    if (id) await adoptGuest(neon(env.DATABASE_URL), guest.id, id, displayName(d.user));
  }
  out.append('set-cookie', guestCookie('', 0));
  return new Response(text, { status: upstream.status, headers: out });
}

function sameOrigin(request, url) {
  const origin = request.headers.get('origin');
  return !origin || origin === url.origin;
}

/* Local testing only: with DEV_AUTH=1 in .dev.vars, a `dev_user=alice` cookie on
   localhost signs you in as a fake player. Never active on the deployed site. */
function devUser(request, env, url) {
  if (env.DEV_AUTH !== '1' || !['localhost', '127.0.0.1'].includes(url.hostname)) return null;
  const m = /(?:^|;\s*)dev_user=([a-z0-9]{1,20})/i.exec(request.headers.get('cookie') || '');
  if (!m) return null;
  const n = m[1].toLowerCase();
  return { id: 'dev-' + n, name: `${n[0].toUpperCase()}${n.slice(1)} Tester`, email: '', dev: true };
}

async function currentUser(request, env, url) {
  const dev = devUser(request, env, url);
  if (dev) return dev;
  const cookie = request.headers.get('cookie');
  if (!cookie) return null;
  if (!cookie.split(';').some(c => c.trim() && !c.trim().startsWith(GUEST_COOKIE + '='))) return guestUser(request, env, url);   // only a guest cookie: skip the sign-in check
  const res = await fetch(authBase(env) + '/get-session', {
    headers: { cookie, origin: url.origin, accept: 'application/json' },
  });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data && data.user && typeof data.user.id === 'string' ? data.user : guestUser(request, env, url);
}

/* ---------- Guest accounts ----------
   A guest plays with a real wallet on the server but has no email or password: the
   `mc_guest` cookie holds a random secret, and the guest's id is a hash of it, so nobody
   can claim a guest's wallet without that cookie. Clearing cookies loses the wallet;
   creating an account keeps it (adoptGuest). Guests stay off the all-time leaderboard. */
const GUEST_COOKIE = 'mc_guest';
const GUEST_DAYS = 400;
function guestCookie(token, days) {
  return `${GUEST_COOKIE}=${token}; Path=/; Max-Age=${days * 86400}; HttpOnly; Secure; SameSite=Lax`;
}
async function guestFromToken(token, env, url) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('mini-casino-guest:' + token)));
  const hex = [...digest.slice(0, 10)].map(b => b.toString(16).padStart(2, '0')).join('');
  // Local tests make dev-guest-… rows, which are cleared with the other test players
  const local = env.DEV_AUTH === '1' && ['localhost', '127.0.0.1'].includes(url.hostname);
  return { id: (local ? 'dev-guest-' : 'guest-') + hex, name: 'Guest ' + hex.slice(0, 4).toUpperCase(), email: '', guest: true };
}
async function guestUser(request, env, url) {
  const m = /(?:^|;\s*)mc_guest=([0-9a-f]{32})(?:;|$)/.exec(request.headers.get('cookie') || '');
  return m ? guestFromToken(m[1], env, url) : null;
}
async function guestRoute(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
  const existing = await currentUser(request, env, url);
  if (existing) return json({ user: userView(existing) });   // already signed in, or already a guest
  const token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
  const user = await guestFromToken(token, env, url);
  const res = json({ user: userView(user) });
  res.headers.append('set-cookie', guestCookie(token, GUEST_DAYS));
  return res;
}
// A guest made an account: their wallet and save become the account's, unless the
// account somehow already has its own
async function adoptGuest(sql, guestId, userId, name) {
  await sql`update wallets set user_id = ${userId}, name = ${name}
            where user_id = ${guestId} and not exists (select 1 from wallets where user_id = ${userId})`;
  await sql`update saves set user_id = ${userId}
            where user_id = ${guestId} and not exists (select 1 from saves where user_id = ${userId})`;
}
const userView = user => ({ id: user.id, name: user.name || '', email: user.email || '', ...(user.dev ? { dev: true } : {}), ...(user.guest ? { guest: true } : {}) });

/* ---------- API ---------- */
/* Delete your account: the wallet and save go, and for a signed-in player the sign-in itself
   (the neon_auth user row; its sessions and password go with it, by cascade). A guest's
   cookie is cleared too. It can't be undone, so the page asks first and sends confirm. */
async function deleteAccount(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
  const body = await request.json().catch(() => null);
  if (!body || body.confirm !== 'DELETE') return json({ error: 'not_confirmed' }, 400);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const sql = neon(env.DATABASE_URL);
  const guest = await guestUser(request, env, url);
  const ids = [user.id, ...(guest && guest.id !== user.id ? [guest.id] : [])];
  await sql`delete from wallets where user_id = any(${ids})`;
  await sql`delete from saves where user_id = any(${ids})`;
  if (!user.guest && !user.dev) await sql`delete from neon_auth."user" where id = ${user.id}`;
  const res = json({ ok: true });
  res.headers.append('set-cookie', `${GUEST_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`);
  return res;
}
async function me(request, env, url) {
  const user = await currentUser(request, env, url);
  return json({ user: user ? userView(user) : null });
}

async function save(request, env, url) {
  if (request.method !== 'GET' && request.method !== 'PUT') return json({ error: 'method_not_allowed' }, 405);
  if (request.method === 'PUT') {
    if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
    if (!(request.headers.get('content-type') || '').includes('application/json')) return json({ error: 'json_required' }, 415);
  }
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  if (user.dev) return json({ error: 'dev_user' }, 403);   // test players never touch the real database
  const sql = neon(env.DATABASE_URL);

  if (request.method === 'GET') return json(await readSave(sql, user.id));

  const text = await request.text();
  if (text.length > MAX_SAVE_BYTES) return json({ error: 'too_large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch (e) { return json({ error: 'bad_json' }, 400); }
  const data = cleanSave(body && body.data);
  const base = body && Number.isInteger(body.base) && body.base >= 0 ? body.base : null;
  if (!data || base === null) return json({ error: 'bad_request' }, 400);
  const result = await writeSave(sql, user.id, data, base);
  return json(result, result.ok ? 200 : 409);
}

/* Only the parts the page saves; the page re-validates every field when it loads them. */
export function cleanSave(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  const out = {};
  for (const key of ['roulette', 'stats']) {   // the wallet and the solo table live on the server now
    if (d[key] && typeof d[key] === 'object' && !Array.isArray(d[key])) out[key] = d[key];
  }
  return out;
}

export async function readSave(sql, userId) {
  const rows = await sql`select data, version from saves where user_id = ${userId}`;
  return rows.length ? { data: rows[0].data, version: rows[0].version } : { data: null, version: 0 };
}

/* Write only if nobody saved since the version this device last saw (`base`).
   On a conflict, return the newer save so the device can load it. The page never sends
   `daily` (the day the bonus was last claimed); the server keeps the stored one. */
export async function writeSave(sql, userId, data, base) {
  const rows = await sql`
    insert into saves (user_id, data, version)
    values (${userId}, ${JSON.stringify(data)}::jsonb, 1)
    on conflict (user_id) do update
      set data = case when saves.data ? 'daily'
                   then excluded.data || jsonb_build_object('daily', saves.data->'daily')
                   else excluded.data end,
          version = saves.version + 1, updated_at = now()
      where saves.version = ${base}
    returning version`;
  if (rows.length) return { ok: true, version: rows[0].version };
  return { ok: false, conflict: true, ...(await readSave(sql, userId)) };
}

/* ---------- Daily bonus ----------
   POST { day: 'YYYY-MM-DD' }, the player's own calendar date. It has to be a date that's
   current somewhere right now (time zones run from UTC-12 to UTC+14), and later than the
   last day claimed. The bonus goes straight into the stored wallet, and the reply carries the whole
   save so the page loads it. */
const DAY_MS = 86400000;
const dayNumber = day => Date.parse(day + 'T00:00:00Z') / DAY_MS;
export function validDay(day, now = Date.now()) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(dayNumber(day))) return false;
  const n = dayNumber(day);
  return n >= Math.floor((now - 12 * 3600000) / DAY_MS) && n <= Math.floor((now + 14 * 3600000) / DAY_MS);
}
async function daily(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const body = await request.json().catch(() => null);
  const day = body && body.day;
  if (!validDay(day)) return json({ error: 'bad_day' }, 400);
  const sql = neon(env.DATABASE_URL);
  const { w, result } = await withWallet(sql, user.id, displayName(user), (w, now) => {
    if (w.dailyDay >= day) return { ok: false, claimed: true };
    w.dailyDay = day;
    w.balance = Math.round((w.balance + DAILY_BONUS) * 100) / 100;
    note(w, DAILY_BONUS, 'Daily bonus', now);
    return { ok: true, granted: DAILY_BONUS };
  });
  return json({ ...result, day: w.dailyDay, wallet: walletView(w) });
}

/* ---------- Wallet, bets and the leaderboard ---------- */
const randInt = n => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const gameCtx = now => ({
  now,
  randInt,
  rand: () => crypto.getRandomValues(new Uint32Array(1))[0] / 4294967296,
  seed: () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join(''),
});
const walletView = w => ({ balance: w.balance, log: w.log, daily: w.dailyDay, weekNet: w.weekNet, rounds: roundsView(w, Date.now()), goof: goofView(w) });

async function goofRoute(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const text = await request.text();
  if (text.length > 1024) return json({ error: 'too_large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch (e) { return json({ error: 'bad_json' }, 400); }
  const sql = neon(env.DATABASE_URL);
  try {
    const { w, result } = await withWallet(sql, user.id, displayName(user), (w, now) => goofAct(w, body, now, randInt));
    return json({ ok: true, ...result, wallet: walletView(w) });
  } catch (err) {
    if (!(err instanceof GoofError)) throw err;
    const w = await loadWallet(sql, user.id, displayName(user));
    return json({ error: err.code, ...err.extra, wallet: walletView(w) }, 409);
  }
}

async function walletRoute(request, env, url) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const sql = neon(env.DATABASE_URL);
  const w = await loadWallet(sql, user.id, displayName(user));
  rollWeek(w, Date.now());
  return json(walletView(w));
}

const MAX_PLAY_BYTES = 8 * 1024;
async function playRoute(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const text = await request.text();
  if (text.length > MAX_PLAY_BYTES) return json({ error: 'too_large' }, 413);
  let body;
  try { body = JSON.parse(text); } catch (e) { return json({ error: 'bad_json' }, 400); }
  if (!body || typeof body.game !== 'string' || typeof body.action !== 'string') return json({ error: 'bad_request' }, 400);
  const sql = neon(env.DATABASE_URL);
  try {
    const { w, result } = await withWallet(sql, user.id, displayName(user), (w, now) => play(w, body.game, body.action, body.args, gameCtx(now)));
    return json({ result, balance: w.balance, weekNet: w.weekNet, log: w.log.slice(0, 10) });   // the newest; the page merges them in
  } catch (err) {
    if (err instanceof PlayError) {
      const w = await loadWallet(sql, user.id, displayName(user));
      return json({ error: err.code, message: err.message, balance: w.balance }, 400);
    }
    throw err;
  }
}

/* Rewarded ads (src/ads.js). GET /api/ads: which provider, the limits and (signed in) how
   many undos are left today. POST /api/ads/offer opens a ticket for the newest loss; POST
   /api/ads/claim { id } pays it once the ad has played. */
async function adsRoute(request, env, url) {
  const cfg = adsConfig(env, url);
  const user = await currentUser(request, env, url);
  const sql = user && cfg.provider ? neon(env.DATABASE_URL) : null;
  if (url.pathname === '/api/ads') {
    if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    let left = 0;
    if (sql) { const w = await loadWallet(sql, user.id, displayName(user)); w.rounds = w.rounds || {}; left = undosLeft(w, Date.now()); }
    return json({ ...cfg, left });
  }
  const step = url.pathname.slice('/api/ads/'.length);
  if (step !== 'offer' && step !== 'claim') return json({ error: 'not_found' }, 404);
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
  if (!cfg.provider) return json({ error: 'ads_off' }, 404);
  if (!user) return json({ error: 'signed_out' }, 401);
  const body = await request.json().catch(() => ({}));
  try {
    const { w, result } = await withWallet(sql, user.id, displayName(user), (w, now) => step === 'offer' ? adOffer(w, now) : adClaim(w, now, body && body.id));
    return json({ ...result, balance: w.balance, weekNet: w.weekNet, log: w.log.slice(0, 10) });
  } catch (err) {
    if (err && err.code) return json({ error: err.code }, 409);
    throw err;
  }
}

// Recent big wins for the home screen's ticker; public, like the leaderboard
async function feedRoute(request, env, url) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const sql = neon(env.DATABASE_URL);
  return json({ wins: await recentWins(sql, Date.now(), env.DEV_AUTH === '1') });
}

// The admin dashboard (public/admin.html): admins only (src/admin.js), never cached
async function adminRoute(request, env, url) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const sql = neon(env.DATABASE_URL);
  if (!(await isAdmin(sql, env, user))) return json({ error: 'forbidden' }, 403);
  return json(await adminStats(sql, Date.now(), env.DEV_AUTH === '1'));   // json() is never cached
}

async function boardRoute(request, env, url) {
  if (request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
  const user = await currentUser(request, env, url);
  const board = url.searchParams.get('board') === 'balance' ? 'balance' : 'week';
  const sql = neon(env.DATABASE_URL);
  return json(await leaderboard(sql, board, user ? user.id : null, Date.now(), env.DEV_AUTH === '1'));
}

/* ---------- Multiplayer rooms ---------- */

// First name and last initial: shown to everyone at the table
function displayName(user) {
  if (user.guest) return user.name;
  const parts = cleanName(user.name, '').split(/\s+/).filter(Boolean);   // nothing offensive (src/names.js)
  if (!parts.length) return 'Player';
  const name = parts.length > 1 ? `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.` : parts[0];
  return name.slice(0, 24);
}

const roomStub = (env, code) => env.ROOMS.get(env.ROOMS.idFromName(code));
const randomUnit = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
const randomSeed = () => [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');

async function createRoom(request, env, url) {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  if (!sameOrigin(request, url)) return json({ error: 'bad_origin' }, 403);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const body = await request.json().catch(() => ({}));
  const name = cleanName(body && body.name, 'Blackjack table', 28);
  for (let i = 0; i < 6; i++) {
    const code = makeCode(randomUnit);
    const res = await roomStub(env, code).fetch('https://room/init', {
      method: 'POST',
      body: JSON.stringify({ code, name, seed: randomSeed(), uid: user.id, display: displayName(user) }),
    });
    if (res.status === 409) continue;   // that code is taken; try another
    return json(await res.json());
  }
  return json({ error: 'busy' }, 503);
}

async function roomRoute(request, env, url, code, isSocket) {
  const stub = roomStub(env, code);
  if (!isSocket) {
    const res = await stub.fetch('https://room/info');
    return json(await res.json(), res.status);
  }
  if (request.headers.get('upgrade') !== 'websocket') return json({ error: 'websocket_required' }, 426);
  if (request.headers.get('origin') !== url.origin) return json({ error: 'bad_origin' }, 403);
  const user = await currentUser(request, env, url);
  if (!user) return json({ error: 'signed_out' }, 401);
  const headers = new Headers(request.headers);
  headers.set('x-user-id', user.id);
  headers.set('x-user-name', displayName(user));
  return stub.fetch(new Request('https://room/ws', { headers }));
}
