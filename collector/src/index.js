// GdePare catalog collector (Cloudflare Worker + D1).
//
// POST /submit   — the app sends anonymous "product -> category" votes.
// GET  /export   — entries that enough installs agree on; the daily GitHub Action writes them into
//                  the catalog repo. Public: it is exactly what the public catalog contains anyway.
//
// The collector never writes to GitHub itself and holds no GitHub credentials.
//
// Against made-up votes: agreement is counted by network, not by install ID (anyone can invent IDs).
// The network is a keyed hash of the sender's IP address (HMAC with the secret SALT, so it can't be
// reversed by trying every address); the IP itself is never stored. Each network also has a daily limit.
// Browsers may send votes only from the GdePare web app (CORS); the Android app sends no Origin.

const KEY_RE = /^[a-z0-9_]+(\.[a-z0-9_]+)?$/;
const NAME_RE = /^[\p{L}\p{N} .,%/&'()+*×-]+$/u;
const MAX_ITEMS = 100;
const MAX_PER_DAY = 2000;
const MAX_PER_NETWORK_DAY = 3000;
const WEB_ORIGINS = ["https://fortunato28.github.io"];
const EXPORT_CACHE_SECONDS = 3600;

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get("Origin");
    if (origin && !WEB_ORIGINS.includes(origin)) return text("Origin not allowed", 403);
    try {
      if (request.method === "OPTIONS" && url.pathname === "/submit") return cors(new Response(null, { status: 204 }), origin);
      if (request.method === "POST" && url.pathname === "/submit") return cors(await submit(request, env), origin);
      if (request.method === "GET" && url.pathname === "/export") return await cachedExport(request, env, ctx);
      if (url.pathname === "/") return text("GdePare catalog collector. Source: https://github.com/Fortunato28/gdepare-catalog");
      return text("Not found", 404);
    } catch (e) {
      return text("Error", 500);
    }
  },
};

async function submit(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.install !== "string" || body.install.length < 16 || !Array.isArray(body.items)) {
    return text("Bad request", 400);
  }
  const items = body.items.slice(0, MAX_ITEMS).filter(valid);
  if (items.length === 0) return json({ accepted: 0 });

  const install = await sha256(body.install);
  const net = "net:" + (await hmac(env.SALT || "", request.headers.get("CF-Connecting-IP") || "unknown"));
  const day = new Date().toISOString().slice(0, 10);
  const q = await env.DB.prepare("SELECT install, count FROM quota WHERE install IN (?, ?) AND day = ?").bind(install, net, day).all();
  for (const r of q.results) {
    const limit = r.install === net ? MAX_PER_NETWORK_DAY : MAX_PER_DAY;
    if (r.count + items.length > limit) return text("Too many", 429);
  }

  const now = Date.now();
  const statements = items.map((it) =>
    env.DB.prepare(
      "INSERT INTO votes (install, name, gtin, category, origin, updated_at, net) VALUES (?, ?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (install, name) DO UPDATE SET gtin = excluded.gtin, category = excluded.category, " +
        "origin = excluded.origin, updated_at = excluded.updated_at, net = excluded.net",
    ).bind(install, it.name, it.gtin || null, it.category, it.origin === "ai" ? "ai" : "manual", now, net),
  );
  statements.push(
    env.DB.prepare(
      "INSERT INTO quota (install, day, count) VALUES (?, ?, ?) " +
        "ON CONFLICT (install, day) DO UPDATE SET count = count + excluded.count",
    ).bind(install, day, items.length),
    env.DB.prepare(
      "INSERT INTO quota (install, day, count) VALUES (?, ?, ?) " +
        "ON CONFLICT (install, day) DO UPDATE SET count = count + excluded.count",
    ).bind(net, day, items.length),
  );
  await env.DB.batch(statements);
  return json({ accepted: items.length });
}

function valid(it) {
  return (
    it && typeof it.name === "string" && it.name.length >= 2 && it.name.length <= 120 && NAME_RE.test(it.name) &&
    !/https?:|www\./i.test(it.name) &&
    typeof it.category === "string" && KEY_RE.test(it.category) && it.category.length <= 64 &&
    (it.gtin == null || (typeof it.gtin === "string" && /^[0-9]{8,14}$/.test(it.gtin)))
  );
}

// The export changes once a day at most: cached for an hour, so repeated requests don't cost database reads.
async function cachedExport(request, env, ctx) {
  const cache = caches.default;
  const key = new Request(new URL("/export", request.url).toString());
  const hit = await cache.match(key);
  if (hit) return hit;
  const res = await exportAgreed(env);
  res.headers.set("Cache-Control", `public, max-age=${EXPORT_CACHE_SECONDS}`);
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

// An entry is exported when at least MIN_VOTES networks voted for a category and it has at least
// AGREEMENT of all votes for that name. Manual corrections count fully, AI answers half. Several installs
// on one network count as one (each network's strongest vote); votes from before networks were recorded
// count per install.
async function exportAgreed(env) {
  const minVotes = Number(env.MIN_VOTES || 3);
  const agreement = Number(env.AGREEMENT || 0.7);
  const { results } = await env.DB.prepare(
    "SELECT name, category, MAX(gtin) AS gtin, SUM(w) AS weight FROM (" +
      "SELECT name, category, MAX(gtin) AS gtin, MAX(CASE WHEN origin = 'manual' THEN 1.0 ELSE 0.5 END) AS w " +
      "FROM votes GROUP BY name, category, COALESCE(net, install)) GROUP BY name, category",
  ).all();
  const byName = new Map();
  for (const r of results) {
    if (!byName.has(r.name)) byName.set(r.name, []);
    byName.get(r.name).push(r);
  }
  const products = [];
  for (const [name, rows] of byName) {
    const total = rows.reduce((s, r) => s + r.weight, 0);
    const best = rows.reduce((a, b) => (b.weight > a.weight ? b : a));
    if (best.weight >= minVotes && best.weight / total >= agreement) {
      const p = { name, category: best.category };
      if (best.gtin) p.gtin = best.gtin;
      products.push(p);
    }
  }
  products.sort((a, b) => a.name.localeCompare(b.name));
  return json({ products });
}

async function hmac(secret, s) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode("gdepare-net:" + secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(s));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function cors(res, origin) {
  if (!origin) return res;
  const r = new Response(res.body, res);
  r.headers.set("Access-Control-Allow-Origin", origin);
  r.headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  r.headers.set("Access-Control-Allow-Headers", "content-type");
  r.headers.set("Access-Control-Max-Age", "86400");
  r.headers.set("Vary", "Origin");
  return r;
}

async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("gdepare:" + s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const text = (t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain" } });
