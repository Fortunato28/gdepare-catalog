// GdePare catalog collector (Cloudflare Worker + D1).
//
// POST /submit   — the app sends anonymous "product -> category" votes.
// GET  /export   — entries that enough installs agree on; the daily GitHub Action writes them into
//                  the catalog repo. Public: it is exactly what the public catalog contains anyway.
//
// The collector never writes to GitHub itself and holds no GitHub credentials.

const KEY_RE = /^[a-z0-9_]+(\.[a-z0-9_]+)?$/;
const MAX_ITEMS = 100;
const MAX_PER_DAY = 2000;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === "POST" && url.pathname === "/submit") return await submit(request, env);
      if (request.method === "GET" && url.pathname === "/export") return await exportAgreed(request, env);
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
  const day = new Date().toISOString().slice(0, 10);
  const q = await env.DB.prepare("SELECT count FROM quota WHERE install = ? AND day = ?").bind(install, day).first();
  if (q && q.count + items.length > MAX_PER_DAY) return text("Too many", 429);

  const now = Date.now();
  const statements = items.map((it) =>
    env.DB.prepare(
      "INSERT INTO votes (install, name, gtin, category, origin, updated_at) VALUES (?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT (install, name) DO UPDATE SET gtin = excluded.gtin, category = excluded.category, " +
        "origin = excluded.origin, updated_at = excluded.updated_at",
    ).bind(install, it.name, it.gtin || null, it.category, it.origin === "ai" ? "ai" : "manual", now),
  );
  statements.push(
    env.DB.prepare(
      "INSERT INTO quota (install, day, count) VALUES (?, ?, ?) " +
        "ON CONFLICT (install, day) DO UPDATE SET count = count + excluded.count",
    ).bind(install, day, items.length),
  );
  await env.DB.batch(statements);
  return json({ accepted: items.length });
}

function valid(it) {
  return (
    it && typeof it.name === "string" && it.name.length >= 2 && it.name.length <= 120 &&
    typeof it.category === "string" && KEY_RE.test(it.category) && it.category.length <= 64 &&
    (it.gtin == null || (typeof it.gtin === "string" && /^[0-9]{8,14}$/.test(it.gtin)))
  );
}

// An entry is exported when at least MIN_VOTES installs voted for a category and it has at least
// AGREEMENT of all votes for that name. Manual corrections count fully, AI answers half.
async function exportAgreed(request, env) {
  const minVotes = Number(env.MIN_VOTES || 3);
  const agreement = Number(env.AGREEMENT || 0.7);
  const { results } = await env.DB.prepare(
    "SELECT name, category, MAX(gtin) AS gtin, " +
      "SUM(CASE WHEN origin = 'manual' THEN 1.0 ELSE 0.5 END) AS weight FROM votes GROUP BY name, category",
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

async function sha256(s) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("gdepare:" + s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const json = (o, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });
const text = (t, status = 200) => new Response(t, { status, headers: { "content-type": "text/plain" } });
