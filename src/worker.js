// BoatLive Worker: serves the map page (./public), SEO pages (/ports, /webcams) and /api/* endpoints.
//
// GET /api/stream            WebSocket. The page sends {"boxes": [[[s, w], [n, e]], ...]} whenever the view
//                            changes; the Worker subscribes upstream (aisstream.io while active, with automatic
//                            fallback to Open Waters AIS /v0/stream or /v1/stream) and relays AIS messages back.
// GET /api/health            { ok, live, providers }.
// GET /api/health?check=1    also probes upstream AIS connectivity and ship registry status.
// GET /api/search?q=genoa    ports and places matching a name (Photon / OpenStreetMap), to fly the map there.
// GET /api/where             the visitor's country, to open the map there.
// GET /api/extra?box=s,w,n,e instant vessel snapshots from Open Waters AIS (AISHub + Kystverket + BarentsWatch +
//                            volunteers) and Finland's Digitraffic (Baltic Sea), cached at Cloudflare's edge.
// GET /api/photo?imo=9811000&name=EVER%20GIVEN   a photo of the ship, with the photographer's credit when needed.
// GET /api/ship?imo=9811000  { mmsi, name, ships } of a ship known by its IMO number, to look for it worldwide.
// GET /api/ship?mmsi=235009590,209479000   { ships: [{ mmsi, name, imo, flag, callsign, kind, lengthM }] }, up to 40,
//                            to name and colour ships whose own name and type messages have not been heard (registry only).
// GET /api/ship?name=OSCAR%20WILDE   { ships: [{ mmsi, name, imo, flag }] } with that name.
//                            Global Fishing Watch's vessel identity registry when GFW_TOKEN is set, else Wikidata (IMO only).
//
// /api/stream also takes {"boxes": [...], "mmsi": [235000000]}: only those ships, used to find one anywhere.

import { renderPortsIndex, renderPortPage, renderWebcamsPage } from './pages.js';

const UPSTREAM = 'https://stream.aisstream.io/v0/stream';
const OPENWATERS_V0 = 'https://ais.openwaters.io/v0/stream';
const OPENWATERS_V1 = 'https://ais.openwaters.io/v1/stream';
const OPENWATERS_VESSELS = 'https://ais.openwaters.io/v1/vessels';
const OPENWATERS_UA = 'BoatLive/1.0 (https://boatlive.uk)';
const AIS_TYPES = [
  'PositionReport',
  'StandardClassBPositionReport',
  'ExtendedClassBPositionReport',
  'LongRangeAisBroadcastMessage',
  'ShipStaticData',
  'StaticDataReport',
];

function withRobotsPolicy(url, res) {
  if (!url.hostname.endsWith('.workers.dev')) return res;
  const headers = new Headers(res.headers);
  headers.set('X-Robots-Tag', 'noindex, nofollow');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    try {
      if (url.pathname === '/api/stream') return stream(request, env, ctx);
      if (url.pathname === '/api/health') return await health(url, env);
      if (url.pathname === '/api/search') return await search(url, ctx);
      if (url.pathname === '/api/where') return where(request);
      if (url.pathname === '/api/ship') return shipLookup(url, env);
      if (url.pathname === '/api/extra') return await extra(url, env, ctx);
      if (url.pathname === '/api/photo') return await photo(url, ctx);
      if (url.pathname === '/api/sailings') return await sailings(env);
      if (url.pathname === '/api/depth') return await depth(url);
    } catch (err) {
      return json({ error: err.message }, 502);
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'not found' }, 404);

    // Canonicalise trailing slashes on SEO directory/port pages.
    if (url.pathname === '/ports/' || url.pathname === '/webcams/' || /^\/ports\/[a-z0-9-]+\/$/.test(url.pathname)) {
      return Response.redirect(`${url.origin}${url.pathname.slice(0, -1)}`, 301);
    }
    if (url.pathname === '/ports') {
      return withRobotsPolicy(url, await renderPortsIndex(env, liveSailingsData));
    }
    if (url.pathname === '/webcams') {
      return withRobotsPolicy(url, await renderWebcamsPage(env));
    }
    const portMatch = url.pathname.match(/^\/ports\/([a-z0-9-]+)$/);
    if (portMatch) {
      const page = await renderPortPage(portMatch[1], env, liveSailingsData);
      if (page) return withRobotsPolicy(url, page);
      return withRobotsPolicy(url, new Response('Port not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8' } }));
    }

    const res = await env.ASSETS.fetch(request);
    return withRobotsPolicy(url, res);
  },
};

const keyOf = (env) => (env.AISSTREAM_API_KEY || '').trim();
const owTokenOf = (env) => String(env.OPENWATERS_TOKEN || env.OPENWATERS_API_KEY || '').trim() || null;

// Clamp a bounding box [s, w, n, e] around its centre so its area stays within Open Waters tier caps.
function clampBoxArea([s, w, n, e], maxArea, step = 0) {
  let s0 = clamp(s, -89.5, 89.5), n0 = clamp(n, -89.5, 89.5);
  if (s0 > n0) [s0, n0] = [n0, s0];
  let w0 = clamp(w, -180, 180), e0 = clamp(e, -180, 180);
  if (w0 > e0) {
    // Antimeridian crossing: focus on the half containing the wider span.
    if (180 - w0 >= e0 + 180) e0 = 180;
    else w0 = -180;
  }
  const latSpan = Math.max(0.1, n0 - s0), lonSpan = Math.max(0.1, e0 - w0);
  const cLat = (s0 + n0) / 2, cLon = (w0 + e0) / 2;
  let lh = latSpan / 2, wh = lonSpan / 2;
  if (latSpan * lonSpan > maxArea) {
    const scale = Math.sqrt(maxArea / (latSpan * lonSpan));
    lh *= scale;
    wh *= scale;
  }
  let s1 = clamp(cLat - lh, -89.5, 89.5), n1 = clamp(cLat + lh, -89.5, 89.5);
  let w1 = clamp(cLon - wh, -180, 180), e1 = clamp(cLon + wh, -180, 180);
  if (step > 0) {
    s1 = Math.max(-89.5, Math.floor(s1 / step) * step);
    n1 = Math.min(89.5, Math.ceil(n1 / step) * step);
    w1 = Math.max(-180, Math.floor(w1 / step) * step);
    e1 = Math.min(180, Math.ceil(e1 / step) * step);
    while ((n1 - s1) * (e1 - w1) > maxArea && (n1 - s1 > step || e1 - w1 > step)) {
      if (e1 - w1 >= n1 - s1 && e1 - w1 > step) { w1 += step / 2; e1 -= step / 2; }
      else if (n1 - s1 > step) { s1 += step / 2; n1 -= step / 2; }
      else break;
    }
  }
  return [s1, w1, n1, e1].map((v) => Math.round(v * 100) / 100);
}

// Convert Open Waters /v1/stream event frame to the aisstream.io message shape our frontend parses.
function owEventToAis(ev) {
  if (!ev || ev.type !== 'event' || !ev.mmsi || !ev.msg_type || !ev.message) return null;
  const msg = { ...ev.message };
  if (msg.Latitude == null && Number.isFinite(ev.lat)) msg.Latitude = ev.lat;
  if (msg.Longitude == null && Number.isFinite(ev.lon)) msg.Longitude = ev.lon;
  const iso = typeof ev.time === 'string' ? ev.time : new Date().toISOString();
  const timeUtc = `${iso.slice(0, 19).replace('T', ' ')} +0000 UTC`;
  return {
    MessageType: ev.msg_type,
    MetaData: {
      MMSI: Number(ev.mmsi),
      ShipName: String(msg.Name || ev.name || ''),
      latitude: ev.lat ?? msg.Latitude ?? null,
      longitude: ev.lon ?? msg.Longitude ?? null,
      time_utc: timeUtc,
    },
    Message: { [ev.msg_type]: msg },
  };
}

// ---------- live AIS relay (aisstream.io + automatic Open Waters AIS fallback) ----------

function stream(request, env, ctx) {
  const key = keyOf(env);
  const owToken = owTokenOf(env);
  if ((request.headers.get('upgrade') || '').toLowerCase() !== 'websocket') {
    return json({ error: 'connect with a WebSocket', live: true }, 426);
  }

  // Ordered upstream chain:
  // When OPENWATERS_TOKEN is configured, Open Waters /v1/stream goes first (merges aisstream.io + AISHub +
  // Kystverket + Digitraffic + volunteer receivers with instant snapshots), failing over cleanly to aisstream.io
  // (e.g. if concurrent stream limits are hit) and then anonymous Open Waters /v1/stream.
  const chain = [];
  if (env.AISSTREAM_URL && key) chain.push({ kind: 'aisstream', url: env.AISSTREAM_URL, key });
  else {
    if (owToken) chain.push({ kind: 'ow-v1', url: OPENWATERS_V1, key: owToken, maxArea: 380 });
    if (key && env.AIS_PROVIDER !== 'openwaters') chain.push({ kind: 'aisstream', url: UPSTREAM, key });
    if (!owToken) chain.push({ kind: 'ow-v1', url: OPENWATERS_V1, key: null, maxArea: 95 });
  }

  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  let up = null, activeProvider = null, sub = null, connecting = false, closed = false, chainIdx = 0;
  let silentTimer = 0;
  const clearSilent = () => { if (silentTimer) { clearTimeout(silentTimer); silentTimer = 0; } };
  const close = (code, reason) => {
    if (closed) return;
    closed = true;
    clearSilent();
    try { server.close(code, reason); } catch { /* already closed */ }
    try { up?.close(1000, 'viewer left'); } catch { /* already closed */ }
  };
  const tell = (msg) => { try { server.send(JSON.stringify(msg)); } catch { /* viewer gone */ } };

  function buildSubscribe(provider, s) {
    if (provider.kind === 'ow-v1') {
      if (s.mmsi.length) return JSON.stringify({ type: 'subscribe', mmsi: s.mmsi.map(Number).slice(0, provider.key ? 50 : 10), snapshot: true });
      const b0 = s.boxes[0];
      const clamped = clampBoxArea([b0[0][0], b0[0][1], b0[1][0], b0[1][1]], provider.maxArea);
      return JSON.stringify({ type: 'subscribe', bbox: [clamped], snapshot: true });
    }
    const boxes = provider.kind === 'ow-v0' && !s.mmsi.length
      ? [(() => { const c = clampBoxArea([s.boxes[0][0][0], s.boxes[0][0][1], s.boxes[0][1][0], s.boxes[0][1][1]], provider.maxArea); return [[c[0], c[1]], [c[2], c[3]]]; })()]
      : s.boxes;
    return JSON.stringify({
      APIKey: provider.key,
      BoundingBoxes: boxes,
      FilterMessageTypes: AIS_TYPES,
      ...(s.mmsi.length ? { FiltersShipMMSI: s.mmsi } : {}),
    });
  }

  async function connect() {
    if (closed || !sub) return;
    connecting = true;
    clearSilent();
    while (chainIdx < chain.length && !closed) {
      const provider = chain[chainIdx++];
      let ws;
      try {
        const headers = provider.kind === 'aisstream'
          ? { Upgrade: 'websocket' }
          : { Upgrade: 'websocket', 'User-Agent': OPENWATERS_UA, ...(provider.key ? { Authorization: `Bearer ${provider.key}` } : {}) };
        const res = await fetch(provider.url, { headers });
        ws = res.webSocket;
        if (!ws) throw new Error(`${provider.kind} answered ${res.status}`);
      } catch (err) {
        if (chainIdx < chain.length) continue;
        tell({ error: `AIS feed unreachable: ${err.message}` });
        return close(1011, 'upstream unreachable');
      }
      if (closed) { try { ws.close(1000, 'viewer left'); } catch {} return; }
      ws.accept();
      up = ws;
      activeProvider = provider;
      connecting = false;
      ws.binaryType = 'arraybuffer';
      const openedAt = Date.now();
      let gotData = false;
      ws.send(buildSubscribe(provider, sub));

      // If this upstream stays silently open with zero ship messages and we have a fallback, fail over after 6 s.
      if (chainIdx < chain.length) {
        silentTimer = setTimeout(() => {
          if (up !== ws || closed || gotData) return;
          up = null;
          activeProvider = null;
          try { ws.close(1000, 'silent failover'); } catch {}
          ctx.waitUntil(connect());
        }, 6000);
      }

      ws.addEventListener('message', async (ev) => {
        if (up !== ws || closed) return;
        try {
          if (provider.kind === 'ow-v1') {
            const text = typeof ev.data === 'string' ? ev.data : ev.data instanceof ArrayBuffer ? new TextDecoder().decode(ev.data) : await ev.data.text();
            const parsed = JSON.parse(text);
            if (parsed.type === 'event') {
              if (!gotData) { gotData = true; clearSilent(); }
              const wrapped = owEventToAis(parsed);
              if (wrapped) server.send(JSON.stringify(wrapped));
            }
            return;
          }
          if (!gotData) { gotData = true; clearSilent(); }
          server.send(typeof ev.data === 'string' || ev.data instanceof ArrayBuffer ? ev.data : await ev.data.arrayBuffer());
        } catch { close(1011, 'viewer gone'); }
      });

      ws.addEventListener('close', (ev) => {
        if (up !== ws || closed) return;
        clearSilent();
        up = null;
        activeProvider = null;
        // If primary upstream dropped quickly or without delivering data, fail over transparently to next provider.
        if (chainIdx < chain.length && (!gotData || Date.now() - openedAt < 15_000)) {
          ctx.waitUntil(connect());
          return;
        }
        tell({ error: `AIS feed closed (${ev.code}${ev.reason ? ` ${ev.reason}` : ''})` });
        close(1011, 'upstream closed');
      });
      ws.addEventListener('error', () => {
        if (up !== ws || closed) return;
        clearSilent();
        up = null;
        activeProvider = null;
        if (chainIdx < chain.length) ctx.waitUntil(connect());
        else close(1011, 'upstream error');
      });
      return;
    }
    connecting = false;
  }

  server.addEventListener('message', (ev) => {
    let m;
    try { m = JSON.parse(typeof ev.data === 'string' ? ev.data : new TextDecoder().decode(ev.data)); } catch { return; }
    const boxes = cleanBoxes(m?.boxes);
    if (!boxes) return;
    const mmsi = Array.isArray(m.mmsi) ? m.mmsi.map(String).filter((v) => /^\d{9}$/.test(v)).slice(0, 50) : [];
    sub = { boxes, mmsi };
    if (up && activeProvider) {
      try { up.send(buildSubscribe(activeProvider, sub)); } catch { close(1011, 'upstream gone'); }
    } else if (!connecting) {
      ctx.waitUntil(connect());
    }
  });
  server.addEventListener('close', () => close(1000, 'bye'));
  server.addEventListener('error', () => close(1011, 'viewer error'));

  return new Response(null, { status: 101, webSocket: client });
}

// At most 4 boxes of [[south, west], [north, east]], rounded, so the key serves map views only.
function cleanBoxes(boxes) {
  if (!Array.isArray(boxes) || !boxes.length) return null;
  const out = [];
  for (const b of boxes.slice(0, 4)) {
    if (!Array.isArray(b) || b.length !== 2) return null;
    const p = b.map((c) => (Array.isArray(c) ? [clamp(+c[0], -90, 90), clamp(+c[1], -180, 180)] : null));
    if (p.some((c) => !c || c.some(Number.isNaN))) return null;
    out.push(p.map((c) => c.map((v) => Math.round(v * 100) / 100)));
  }
  return out;
}

// ---------- a ship's MMSI from its IMO number ----------

const GFW = 'https://gateway.api.globalfishingwatch.org/v3/vessels/search';
// The secret is GFW_TOKEN; "GFW-TOKEN" is accepted too, as Cloudflare allows both spellings.
const gfwToken = (env) => String(env.GFW_TOKEN || env['GFW-TOKEN'] || env.GFW_API_TOKEN || '').trim() || null;

async function shipLookup(url, env) {
  const token = gfwToken(env);
  const imo = url.searchParams.get('imo') || '';
  const name = (url.searchParams.get('name') || '').toUpperCase().replace(/\s+/g, ' ').trim();
  if (!token) return name || url.searchParams.has('mmsi') ? json({ ships: [], source: null }) : shipByImo(url);
  if (url.searchParams.has('mmsi')) return shipsByMmsi(url, token);
  if (imo && !/^\d{7}$/.test(imo)) return json({ error: 'imo must be 7 digits' }, 400);
  if (!imo && name.length < 3) return json({ error: 'give an imo number or a name' }, 400);
  const cache = caches.default;
  const cacheKey = new Request(`https://cache.ship-track/ship/gfw1?imo=${imo}&name=${encodeURIComponent(name)}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  const q = new URLSearchParams({ 'datasets[0]': 'public-global-vessel-identity:latest', limit: '20',
    ...(imo ? { where: `imo = '${imo}'` } : { query: name }) });
  const r = await fetch(`${GFW}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
  if (!r.ok) {
    if (imo) return shipByImo(url); // registry down or token refused: the old lookup still answers
    return json({ ships: [], error: `ship registry answered ${r.status}` });
  }
  // One row per MMSI, from what ships broadcast (and registries), newest transmission first.
  const seen = new Map();
  for (const entry of (await r.json()).entries || []) {
    for (const v of [...(entry.selfReportedInfo || []), ...(entry.registryInfo || [])]) {
      const mmsi = /^\d{9}$/.test(v.ssvid || '') ? +v.ssvid : null;
      if (!mmsi) continue;
      const row = { mmsi, name: v.shipname || null, imo: /^\d{7}$/.test(v.imo || '') ? +v.imo : null, flag: v.flag || null,
        last: v.transmissionDateTo || null };
      const old = seen.get(mmsi);
      if (!old || (row.last && (!old.last || row.last > old.last))) seen.set(mmsi, { ...old, ...Object.fromEntries(Object.entries(row).filter(([, x]) => x != null)) });
    }
  }
  let ships = [...seen.values()].sort((a, b) => String(b.last || '').localeCompare(String(a.last || '')));
  if (name) ships = ships.filter((v) => (v.name || '').toUpperCase().includes(name)).slice(0, 10);
  const res = json(imo ? { imo: +imo, mmsi: ships[0]?.mmsi || null, name: ships[0]?.name || null, ships, source: 'gfw' } : { ships, source: 'gfw' });
  res.headers.set('Cache-Control', `public, max-age=${ships.length ? 86_400 : 3600}`);
  await cache.put(cacheKey, res.clone());
  return res;
}

// Registry identity of up to 40 ships at once. Each ship is cached on its own for a week, so busy areas cost few calls.
const KINDS = [[/PASSENGER|FERRY|CRUISE/, 'passenger'], [/TANKER|BUNKER/, 'tanker'], [/FISH|TRAWL|LONGLINE|SEINE|SQUID|POT|GILL|TROLL/, 'fishing'],
  [/CARGO|CARRIER|CONTAINER|BULK|REEFER/, 'cargo'], [/TUG|SUPPORT|PILOT|DREDG|SEISMIC|RESEARCH|PATROL/, 'service'], [/PLEASURE|YACHT|SAIL/, 'pleasure']];
async function shipsByMmsi(url, token) {
  const want = [...new Set((url.searchParams.get('mmsi') || '').split(',').filter((v) => /^\d{9}$/.test(v)))].slice(0, 40);
  if (!want.length) return json({ error: 'give up to 40 MMSIs, comma separated' }, 400);
  const cache = caches.default;
  const key = (m) => new Request(`https://cache.ship-track/ship/mmsi/v1/${m}`);
  const ships = [], missing = [];
  await Promise.all(want.map(async (m) => {
    const hit = await cache.match(key(m));
    if (!hit) { missing.push(m); return; }
    const v = await hit.json();
    if (v.mmsi) ships.push(v);
  }));
  if (missing.length) {
    const q = new URLSearchParams({ 'datasets[0]': 'public-global-vessel-identity:latest', limit: '50',
      where: missing.map((m) => `ssvid = '${m}'`).join(' OR ') });
    const r = await fetch(`${GFW}?${q}`, { headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) return json({ ships, error: `ship registry answered ${r.status}` });
    const found = new Map();
    for (const entry of (await r.json()).entries || []) {
      const self = (entry.selfReportedInfo || []).filter((v) => missing.includes(v.ssvid))
        .sort((a, b) => String(b.transmissionDateTo).localeCompare(String(a.transmissionDateTo)))[0];
      const reg = (entry.registryInfo || []).find((v) => missing.includes(v.ssvid));
      const m = self?.ssvid || reg?.ssvid;
      if (!m || found.has(m)) continue;
      const c = entry.combinedSourcesInfo?.[0] || {};
      const types = [...(c.shiptypes || []).map((t) => t.name), ...(reg?.geartypes || [])].join(' ');
      found.set(m, { mmsi: +m, name: self?.shipname || reg?.shipname || null, imo: +(self?.imo || reg?.imo) || null,
        flag: self?.flag || reg?.flag || null, callsign: self?.callsign || reg?.callsign || null,
        kind: KINDS.find(([re]) => re.test(types))?.[1] || null, lengthM: Math.round(c.bestLengthM?.[0]?.value || reg?.lengthM || 0) || null });
    }
    for (const m of missing) {
      const v = found.get(m) || { mmsi: null };
      if (v.mmsi) ships.push(v);
      // Unknown ships are asked again after a day, known ones after a week.
      await cache.put(key(m), json(v, 200, { 'Cache-Control': `public, max-age=${v.mmsi ? 7 * 86_400 : 86_400}` }));
    }
  }
  return json({ ships, source: 'gfw' });
}

async function shipByImo(url) {
  const imo = url.searchParams.get('imo') || '';
  if (!/^\d{7}$/.test(imo)) return json({ error: 'imo must be 7 digits' }, 400);
  const cache = caches.default;
  const cacheKey = new Request(`https://cache.ship-track/ship/v1?imo=${imo}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  const sparql = `SELECT ?mmsi ?name WHERE { ?s wdt:P458 "${imo}". OPTIONAL { ?s wdt:P587 ?mmsi }
    OPTIONAL { ?s rdfs:label ?name FILTER(LANG(?name) = "en") } } LIMIT 1`;
  const r = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`,
    { headers: { 'User-Agent': WIKI_UA, Accept: 'application/sparql-results+json' } });
  if (!r.ok) return json({ error: `ship lookup answered ${r.status}` }, 502);
  const row = (await r.json()).results?.bindings?.[0] || {};
  const mmsi = /^\d{9}$/.test(row.mmsi?.value || '') ? +row.mmsi.value : null;
  const res = json({ imo: +imo, mmsi, name: row.name?.value || null });
  res.headers.set('Cache-Control', `public, max-age=${mmsi ? 86_400 : 3600}`);
  await cache.put(cacheKey, res.clone());
  return res;
}

// ---------- health check ----------

async function health(url, env) {
  const key = keyOf(env);
  const owToken = owTokenOf(env);
  const out = { ok: true, live: true, providers: { aisstream: Boolean(key), openwaters: owToken ? 'token' : 'anonymous' } };
  if (!url.searchParams.has('check')) return json(out, 200, { 'Cache-Control': 'no-store' });
  if (key) {
    out.keyLength = key.length;
    out.check = await probe(env.AISSTREAM_URL || UPSTREAM, key);
  }
  try {
    const headers = { 'User-Agent': OPENWATERS_UA, ...(owToken ? { Authorization: `Bearer ${owToken}` } : {}) };
    const owRes = await fetch(`${OPENWATERS_VESSELS}?bbox=50.6,1.0,51.3,2.3&kind=vessel&max_age=30m`, { headers });
    const owData = owRes.ok ? await owRes.json() : null;
    out.openwaters = { status: owRes.status, sampleVessels: owData?.features?.length ?? 0 };
  } catch (err) {
    out.openwaters = { error: err.message };
  }
  // Ship registry: which secret names look like it (names only, never values) and whether it answers.
  out.gfw = { names: Object.keys(env).filter((k) => /gfw/i.test(k)), set: Boolean(gfwToken(env)) };
  if (out.gfw.set) {
    const r = await fetch(`${GFW}?datasets[0]=public-global-vessel-identity:latest&limit=1&query=EVER%20GIVEN`,
      { headers: { Authorization: `Bearer ${gfwToken(env)}` } }).catch((err) => ({ status: err.message }));
    out.gfw.status = r.status;
  }
  return json(out, 200, { 'Cache-Control': 'no-store' });
}

async function probe(target, key) {
  let ws;
  try {
    const res = await fetch(target, { headers: { Upgrade: 'websocket' } });
    ws = res.webSocket;
    if (!ws) return { result: 'failed', detail: `aisstream.io answered HTTP ${res.status} instead of opening a WebSocket` };
  } catch (err) {
    return { result: 'failed', detail: `could not reach aisstream.io: ${err.message}` };
  }
  ws.accept();
  ws.binaryType = 'arraybuffer';
  return new Promise((resolve) => {
    let timer = 0;
    const done = (v) => { clearTimeout(timer); try { ws.close(1000, 'check done'); } catch { /* closed */ } resolve(v); };
    timer = setTimeout(() => done({ result: 'connected, but no ship message within 10 s' }), 10_000);
    ws.addEventListener('message', async (ev) => {
      const text = typeof ev.data === 'string' ? ev.data : ev.data instanceof ArrayBuffer ? new TextDecoder().decode(ev.data) : await ev.data.text();
      let m = null;
      try { m = JSON.parse(text); } catch { /* not JSON */ }
      if (m?.error) done({ result: 'rejected', detail: m.error });
      else if (m?.MessageType === 'SubscriptionConfirmation') return; // key accepted; wait for a ship
      else done({ result: 'working', firstMessage: m ? m.MessageType : text.slice(0, 80) });
    });
    ws.addEventListener('close', (ev) => done({ result: 'closed', detail: `code ${ev.code} ${ev.reason || ''}`.trim() }));
    // The English Channel is always busy, so a working feed answers within a second or two.
    ws.send(JSON.stringify({ APIKey: key, BoundingBoxes: [[[49.5, -2], [51.5, 2.5]]], FilterMessageTypes: AIS_TYPES }));
  });
}

// ---------- place search ----------

async function search(url, ctx) {
  const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
  if (q.length < 2) return json({ places: [] });
  const upstream = `https://photon.komoot.io/api/?limit=6&lang=en&q=${encodeURIComponent(q)}`;
  const cache = caches.default;
  const cacheKey = new Request(`https://cache.ship-track/search?q=${encodeURIComponent(q.toLowerCase())}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;
  const res = await fetch(upstream, { headers: { 'User-Agent': 'ship-track (Cloudflare Worker)' } });
  if (!res.ok) return json({ error: `search answered ${res.status}` }, 502);
  const data = await res.json();
  const places = (data.features || []).map((f) => {
    const p = f.properties || {};
    const [lon, lat] = f.geometry?.coordinates || [];
    const port = /harbour|port|marina|ferry|pier|dock/i.test(`${p.osm_value} ${p.osm_key} ${p.name}`);
    return { name: p.name, detail: [p.city !== p.name ? p.city : null, p.country].filter(Boolean).join(', '), cc: p.countrycode || null, lat, lon, port,
      extent: p.extent || null };
  }).filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon));
  const out = json({ places }, 200, { 'Cache-Control': 'public, max-age=86400' });
  ctx.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

// ---------- ship photos ----------
// Photos come from the free media library behind Wikipedia (Wikimedia Commons), which files ships
// by IMO number ("Category:IMO 9811000" -> ship-name subcategories) and MMSI; Wikidata also links
// IMO numbers to a lead photo (P18) and Commons category (P373). Only real outside views of ships
// are kept, and only public-domain or Creative Commons BY / BY-SA ones: the latter need the
// photographer and licence named, which the page shows as plain text. Up to 8 photos are returned
// per ship and cached for a week.

const WIKI_UA = 'ship-track/1.0 (https://github.com/danielromer-droid/ship-track)';
const COMMONS = 'https://commons.wikimedia.org/w/api.php?format=json&formatversion=2&origin=*';
const IMAGE_INFO = '&prop=imageinfo|categories&clshow=!hidden&cllimit=max'
  + '&iiprop=url|mime|size|extmetadata&iiurlwidth=800&iiextmetadatafilter=Artist|LicenseShortName';
const SHIP_CATEGORY = /\b(?:IMO \d{7}|MMSI \d{9})\b|ship|vessel|ferr(y|ies)|tanker|carrier|boat|tug|yacht|trawler|dredger|cruise|freighter|barge|liner|coaster|reefer|ro-ro|container|navy|naval|watercraft|catamaran|lifeboat|icebreaker|schooner|ketch|navire|bateau|schiff|schip|f[äa]hre|fartyg|barco|nave|traghetto/i;
const NOT_OUTSIDE_VIEW = /interior|inside|cabin|wheelhouse|engine|lounge|restaurant|plan\b|plans\b|map|logo|emblem|crest|badge|flag|crew|captain|menu|ticket|model|drawing|diagram|poster|stamp|coin|postcard|sign\b|plaque|bell|propeller|anchor|funnel|figurehead|lifeboat|lifebuoy|lifering|preserver|corridor|stair|atrium|theat(er|re)|pool|spa\b|casino|suite|stateroom|toilet|kitchen|galley|cafeteria|buffet|ceremony|christening|portrait|people|museum|screenshot|document/i;
const NOT_OUTSIDE_CATEGORY = /interior|engine room|wheelhouse|ship bridges|bridges of ships|deck plan|cabins|crew|ship models|models of|drawings|diagrams|logos|maps\b|people/i;
const FREE = /^(public domain|pd\b|cc0)/i;
const CREDITED = /^cc[- ]by(-sa)?[- ]\d/i;
const MAX_PHOTOS = 8;

const normShip = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

function shipSearchCandidates(raw) {
  const base = String(raw || '').replace(/[_]+/g, ' ').replace(/\.(?=[A-Za-z])/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 48);
  const out = [];
  const add = (s) => {
    const t = s.trim();
    if (normShip(t).length >= 5 && !out.some((x) => normShip(x) === normShip(t))) out.push(t);
  };
  if (base) add(base);
  const stripped = base
    .replace(/^(?:F\.?\/?V|M\.?\/?V|M\.?S\.?|S\.?\/?V|R\.?\/?V|T\.?\/?S|M\.?Y\.?|S\.?Y\.?|HMS|RNLB)\s+/i, '')
    .replace(/^[A-Z]{1,3}[- ]?\d{1,4}\s+/i, '')
    .replace(/\s+[A-Z]{1,3}\d{1,4}$/i, '');
  if (stripped && stripped !== base) add(stripped);
  return out;
}

async function photo(url, ctx) {
  const imo = (url.searchParams.get('imo') || '').trim();
  const mmsi = (url.searchParams.get('mmsi') || '').trim();
  const rawName = (url.searchParams.get('name') || '').trim().slice(0, 50);
  const nameNorm = normShip(rawName);
  const candidates = shipSearchCandidates(rawName);
  if (imo && !/^\d{7}$/.test(imo)) return json({ error: 'imo must be 7 digits' }, 400);
  if (mmsi && !/^\d{9}$/.test(mmsi)) return json({ error: 'mmsi must be 9 digits' }, 400);
  if (!imo && !mmsi && !candidates.length) return json({ error: 'give an imo number or a ship name' }, 400);

  const cache = caches.default;
  const cacheKey = new Request(`https://cache.ship-track/photo/v4?imo=${imo}&mmsi=${mmsi}&name=${encodeURIComponent(nameNorm)}`);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const wiki = (u, ms = 6000) => fetch(u, { headers: { 'User-Agent': WIKI_UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`photo search answered ${r.status}`))));

  const fetchCatFiles = (catTitle, limit = 20) => wiki(
    `${COMMONS}&action=query&generator=categorymembers&gcmtype=file&gcmlimit=${limit}`
    + `&gcmtitle=${encodeURIComponent(catTitle)}${IMAGE_INFO}`,
  ).then((d) => d.query?.pages || []).catch(() => []);

  const fetchCatTree = async (rootTitle) => {
    const d = await wiki(
      `${COMMONS}&action=query&list=categorymembers&cmtype=file|subcat&cmlimit=25&cmtitle=${encodeURIComponent(rootTitle)}`,
    ).catch(() => null);
    const members = d?.query?.categorymembers || [];
    if (!members.length) return [];
    const hasFiles = members.some((m) => m.ns === 6);
    const subcats = members
      .filter((m) => m.ns === 14 && !NOT_OUTSIDE_CATEGORY.test(m.title))
      .map((m) => m.title)
      .sort((a, b) => {
        const am = nameNorm.length >= 4 && normShip(a).includes(nameNorm) ? 1 : 0;
        const bm = nameNorm.length >= 4 && normShip(b).includes(nameNorm) ? 1 : 0;
        return bm - am || a.localeCompare(b);
      });
    const jobs = [];
    if (hasFiles) jobs.push(fetchCatFiles(rootTitle, 20));
    for (const sc of subcats.slice(0, 2)) jobs.push(fetchCatFiles(sc, 20));
    return (await Promise.all(jobs)).flat();
  };

  let match = 'imo';
  let pages = [];
  let heroTitle = null;

  // 1. Verified IMO lookup: Category:IMO XXXXXXX (files + ship-name subcategories) in parallel with Wikidata P18/P373.
  if (imo) {
    const sparql = `SELECT ?img ?cat WHERE { ?ship wdt:P458 "${imo}". OPTIONAL { ?ship wdt:P18 ?img } OPTIONAL { ?ship wdt:P373 ?cat } } LIMIT 1`;
    const [catPages, wdRow] = await Promise.all([
      fetchCatTree(`Category:IMO ${imo}`),
      wiki(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(sparql)}`, 4500)
        .then((d) => d.results?.bindings?.[0] || null)
        .catch(() => null),
    ]);
    pages.push(...catPages);
    const wdFile = wdRow?.img?.value && decodeURIComponent(wdRow.img.value.split('/Special:FilePath/')[1] || '');
    if (wdFile) {
      heroTitle = `File:${wdFile.replace(/_/g, ' ')}`;
      if (!pages.some((pg) => pg.title === heroTitle)) {
        const wdPages = await wiki(`${COMMONS}&action=query&titles=${encodeURIComponent(heroTitle)}${IMAGE_INFO}`)
          .then((d) => d.query?.pages || []).catch(() => []);
        pages.push(...wdPages);
      }
    }
    if (!pages.some(isShipPhoto) && wdRow?.cat?.value) {
      pages.push(...await fetchCatFiles(`Category:${wdRow.cat.value}`, 20));
    }
    if (!pages.some(isShipPhoto)) {
      const imoSearch = await wiki(
        `${COMMONS}&action=query&generator=search&gsrnamespace=6&gsrlimit=12`
        + `&gsrsearch=${encodeURIComponent(`"IMO ${imo}" filetype:bitmap`)}${IMAGE_INFO}`,
      ).then((d) => d.query?.pages || []).catch(() => []);
      pages.push(...imoSearch);
    }
  }

  // 2. Verified MMSI lookup: helps yachts, tugs, lifeboats and coastal vessels without an IMO number.
  if (!pages.some(isShipPhoto) && mmsi) {
    match = 'mmsi';
    pages = await fetchCatTree(`Category:MMSI ${mmsi}`);
    if (!pages.some(isShipPhoto)) {
      pages = await wiki(
        `${COMMONS}&action=query&generator=search&gsrnamespace=6&gsrlimit=12`
        + `&gsrsearch=${encodeURIComponent(`"MMSI ${mmsi}" filetype:bitmap`)}${IMAGE_INFO}`,
      ).then((d) => d.query?.pages || []).catch(() => []);
    }
  }

  // 3. Name lookup: exact ship category or Commons filenames carrying the ship's name (accent-aware).
  if (!pages.some(isShipPhoto) && candidates.length) {
    match = 'name';
    for (const cand of candidates) {
      const nCand = normShip(cand);
      const catHit = await wiki(
        `${COMMONS}&action=query&list=search&srnamespace=14&srlimit=6&srsearch=${encodeURIComponent(`intitle:"${cand}" ship`)}`,
      ).then((d) => (d.query?.search || []).find((c) => {
        const nt = normShip(c.title.replace(/^Category:/i, ''));
        return nt === nCand || nt.startsWith(`${nCand} SHIP`);
      })).catch(() => null);
      if (catHit) {
        pages = await fetchCatFiles(catHit.title, 20);
        if (pages.some(isShipPhoto)) break;
      }
      const found = await wiki(
        `${COMMONS}&action=query&generator=search&gsrnamespace=6&gsrlimit=20`
        + `&gsrsearch=${encodeURIComponent(`intitle:"${cand}" filetype:bitmap`)}${IMAGE_INFO}`,
      ).then((d) => d.query?.pages || []).catch(() => []);
      const words = new RegExp(`(^| )${nCand}( |$)`);
      pages = found.filter((pg) => words.test(normShip(pg.title.replace(/^File:/i, ''))));
      if (pages.some(isShipPhoto)) break;
    }
  }

  // Deduplicate and rank: prefer current ship name, Wikidata hero photo, high resolution, wide framing.
  const seen = new Set();
  const valid = [];
  for (const pg of pages) {
    if (!pg?.title || seen.has(pg.title) || !isShipPhoto(pg)) continue;
    seen.add(pg.title);
    const info = pg.imageinfo[0];
    const cats = (pg.categories || []).map((c) => c.title);
    const ratio = info.width / info.height;
    let score = 0;
    if (nameNorm.length >= 4 && (normShip(pg.title).includes(nameNorm) || cats.some((c) => normShip(c).includes(nameNorm)))) score += 20;
    if (heroTitle && pg.title === heroTitle) score += 12;
    if (info.width >= 1000) score += 6;
    if (ratio >= 1.3 && ratio <= 2.1) score += 4;
    if (/geograph\.org\.uk/i.test(pg.title)) score -= 4;
    valid.push({ pg, score });
  }
  valid.sort((a, b) => b.score - a.score || a.pg.title.localeCompare(b.pg.title));

  const items = valid.slice(0, MAX_PHOTOS).map(({ pg }) => {
    const info = pg.imageinfo[0];
    const meta = info.extmetadata || {};
    const license = meta.LicenseShortName?.value || '';
    const author = photographer(stripTags(meta.Artist?.value));
    return {
      photo: info.thumburl || info.url,
      full: info.url,
      credit: FREE.test(license) ? null : [author, license].filter(Boolean).join(', '),
    };
  });

  const body = items.length ? {
    photo: items[0].photo,
    full: items[0].full,
    match,
    credit: items[0].credit,
    photos: items,
  } : { photo: null, photos: [] };
  const out = json(body, 200, { 'Cache-Control': 'public, max-age=604800' });
  ctx.waitUntil(cache.put(cacheKey, out.clone()));
  return out;
}

// A photo of a ship seen from outside, under a licence the page can honour.
function isShipPhoto(page) {
  const info = page.imageinfo?.[0];
  if (!info || !/^image\/(jpeg|webp)$/.test(info.mime || '')) return false;
  if (info.width < 640 || info.width < info.height * 1.15) return false; // ships are photographed side on
  const license = info.extmetadata?.LicenseShortName?.value || '';
  if (!FREE.test(license) && !CREDITED.test(license)) return false;
  const cats = (page.categories || []).map((c) => c.title);
  if (!cats.some((c) => SHIP_CATEGORY.test(c))) return false;
  return !NOT_OUTSIDE_VIEW.test(page.title.replace(/^File:/, '')) && !cats.some((c) => NOT_OUTSIDE_CATEGORY.test(c));
}

// Just the photographer's name: credits often add who uploaded it, and where.
function photographer(text) {
  return text.split(/\b(?:uploaded|released|via|from (?:the )?\w*wiki|wiki\w*|commons|flickr)\b/i)[0]
    .replace(/\buser:/gi, '').replace(/^(?:work|photo|photograph)?\s*(?:from|by)\s+/i, '').replace(/^own work\b/i, '')
    .replace(/[\s,;:.(-]+$/, '').trim();
}

function stripTags(html) {
  return String(html || '').replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ').trim().slice(0, 80);
}

// ---------- extra open feeds ----------
// Fintraffic's Digitraffic publishes every ship its Baltic coast stations hear, free and without a
// key (CC BY 4.0). Positions are cached for 20 s and ship details for 10 min, for all visitors.

const DIGITRAFFIC = 'https://meri.digitraffic.fi/api/ais/v1';
const DIGITRAFFIC_AREA = [57, 15, 67, 34]; // s, w, n, e

async function cachedJson(ctx, url, seconds) {
  const cache = caches.default;
  const key = new Request(`https://cache.ship-track/extra?u=${encodeURIComponent(url)}`);
  const hit = await cache.match(key);
  if (hit) return hit.json();
  const res = await fetch(url, { headers: { 'Digitraffic-User': 'ship-track', 'Accept-Encoding': 'gzip' } });
  if (!res.ok) throw new Error(`Digitraffic answered ${res.status}`);
  const text = await res.text();
  ctx.waitUntil(cache.put(key, new Response(text, { headers: { 'Cache-Control': `public, max-age=${seconds}` } })));
  return JSON.parse(text);
}

// ---------- Ferry sailings by ship: P&O and Irish Ferries ----------
// Read from the schedules the operators show on their own sites, at most once an hour each, and
// returned in the shape of data/ferries.json plus the ship's name (and any delay) on each sailing.
const PO_ROUTES = [['DOCA', 'Europe/London', 'Europe/Paris'], ['CADO', 'Europe/Paris', 'Europe/London']];
const PO_PORTS = { DVR: ['Dover', 51.126, 1.329], CQF: ['Calais', 50.966, 1.864] };
const UA = 'ship-track (github.com/danielromer-droid/ship-track)';
const IF_PAGES = ['dover-calais', 'dublin-holyhead', 'rosslare-pembroke', 'ireland-france'];
const IF_PORTS = {
  Dover: [51.126, 1.329, 'Europe/London'], Calais: [50.966, 1.864, 'Europe/Paris'], Dublin: [53.347, -6.195, 'Europe/Dublin'],
  Holyhead: [53.311, -4.627, 'Europe/London'], Rosslare: [52.252, -6.334, 'Europe/Dublin'], Pembroke: [51.684, -4.949, 'Europe/London'],
  Cherbourg: [49.650, -1.617, 'Europe/Paris'], Roscoff: [48.720, -3.966, 'Europe/Paris'],
};
// Irish Ferries ships also appear in P&O's Dover–Calais schedule, which they share.
const IRISH_SHIP = /INISHMORE|OSCAR WILDE|ULYSSES|YEATS|JAMES JOYCE|INNISFREE|ISLE OF/i;

// "2026-10-25T17:20:00" in a time zone, as minutes since 1970.
function localMinutes(text, tz) {
  const guess = Date.parse(`${text}Z`);
  if (!Number.isFinite(guess)) return null;
  const offset = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(t).map((x) => [x.type, x.value]));
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - t;
  };
  let t = guess - offset(guess);
  t = guess - offset(t); // right across a clock change
  return Math.round(t / 60000);
}

async function hourlyCached(key, load) {
  const req = new Request(`https://cache.ship-track/${key}&h=${Math.floor(Date.now() / 3600000)}`);
  const hit = await caches.default.match(req);
  if (hit) return hit.json();
  const data = await load();
  await caches.default.put(req, new Response(JSON.stringify(data), { headers: { 'Cache-Control': 'public, max-age=3600' } }));
  return data;
}

async function poSailings() {
  const hour = Math.floor(Date.now() / 3600000) * 3600000;
  const iso = (t) => new Date(t).toISOString().slice(0, 19) + 'Z';
  const out = [];
  await Promise.all(PO_ROUTES.map(([route, depTz, arrTz]) => hourlyCached(`po?r=${route}`, async () => {
    const res = await fetch(`https://www.pofreight.com/api/sailings?route=${route}&start=${iso(hour - 6 * 3600000)}&end=${iso(hour + 72 * 3600000)}`,
      { headers: { Accept: 'application/json', 'User-Agent': UA } });
    const list = res.ok ? await res.json().catch(() => []) : [];
    if (!Array.isArray(list)) return [];
    return list.flatMap((v) => {
      const a = PO_PORTS[v.departurePortCode], b = PO_PORTS[v.arrivalPortCode];
      const dep = localMinutes(v.departureDateTimeLocalToPort, depTz), arr = localMinutes(v.arrivalDateTimeLocalToPort, arrTz);
      if (!a || !b || dep == null || arr == null || /cancel/i.test(v.status || '')) return [];
      return [[a[0], b[0], dep, arr, String(v.vesselName || ''), '']];
    });
  }).then((l) => out.push(...l)).catch(() => {}))); // one direction failing still returns the other
  return out;
}

// Irish Ferries list today's sailings per route as small tables: route, times, ship and status.
async function irishSailings() {
  const out = [];
  const text = (h) => h.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  await Promise.all(IF_PAGES.map((page) => hourlyCached(`if?p=${page}`, async () => {
    const res = await fetch(`https://www.irishferries.com/uk-en/sailing-updates/${page}/`, { headers: { 'User-Agent': UA } });
    if (!res.ok) return [];
    const html = await res.text();
    const rows = [];
    for (const chunk of html.split('tab-sailing-row').slice(1)) {
      const cell = (label) => { const m = chunk.match(new RegExp(`${label}</td>\\s*<td[^>]*>([\\s\\S]*?)</td>`)); return m ? text(m[1]) : ''; };
      const [from, to] = cell('Route').split(/\s+-\s+/);
      const dep = cell('Scheduled Departure').match(/(\d\d):(\d\d)/), arr = cell('Scheduled Arrival').match(/(\d\d):(\d\d)/);
      const status = text((chunk.match(/class="status[^"]*">([\s\S]*?)<\/div>/) || [])[1] || '');
      const a = IF_PORTS[from], b = IF_PORTS[to];
      if (!a || !b || !dep || !arr || /cancel/i.test(status)) continue;
      // The page lists today's sailings, in each port's own time.
      const day = new Intl.DateTimeFormat('en-CA', { timeZone: a[2] }).format(new Date());
      const d = localMinutes(`${day}T${dep[1]}:${dep[2]}:00`, a[2]);
      let r = localMinutes(`${day}T${arr[1]}:${arr[2]}:00`, b[2]);
      if (d == null || r == null) continue;
      while (r <= d) r += 1440; // arrives after midnight
      rows.push([from, to, d, r, cell('Ship'), /delay/i.test(status) ? 'Delayed' : '']);
    }
    return rows;
  }).then((l) => out.push(...l)).catch(() => {})));
  return out;
}

// DFDS publish every departure on their network, in UTC, without the ship's name. Port positions
// come from our own UN/LOCODE list. Dieppe–Newhaven is left out: its open timetable is already in.
let portList = null;
async function dfdsSailings(env) {
  portList ||= env.ASSETS.fetch('https://assets.local/data/ports.json').then((r) => r.json()).catch(() => ({}));
  const ports = await portList;
  const day = (d) => new Date(Date.now() + d * 86400000).toISOString().slice(0, 10);
  const list = await hourlyCached('dfds?v=1', async () => {
    const res = await fetch(`https://api.hellman.oxygen.dfds.cloud/prod/servicesunifiedbff/api/v2/departures?fromdate=${day(0)}&todate=${day(3)}`,
      { headers: { Accept: 'application/json', 'User-Agent': UA } });
    const d = res.ok ? await res.json().catch(() => ({})) : {};
    return Array.isArray(d.departures) ? d.departures : [];
  }).catch(() => []);
  const where = (p) => {
    const lo = p?.unlocode || '', q = ports[lo.slice(0, 2)]?.[lo.slice(2)];
    if (q && q.length >= 3) return [p.name, q[1], q[2]];
    const ours = Object.values(PO_PORTS).find((x) => x[0] === p?.name) || (IF_PORTS[p?.name] && [p.name, IF_PORTS[p.name][0], IF_PORTS[p.name][1]]);
    return ours || null;
  };
  const out = [];
  for (const v of list) {
    const a = v.route?.departurePort, b = v.route?.arrivalPort;
    if (!a || !b || /^(NHN|DPP)$/.test(a.code) && /^(NHN|DPP)$/.test(b.code)) continue;
    const pa = where(a), pb = where(b);
    const dep = Date.parse(v.scheduledDepartureTime), arr = Date.parse(v.scheduledArrivalTime);
    if (!pa || !pb || !Number.isFinite(dep) || !Number.isFinite(arr)) continue;
    out.push([pa, pb, Math.round(dep / 60000), Math.round(arr / 60000)]);
  }
  return out;
}

async function liveSailingsData(env) {
  const [po, irish, dfds] = await Promise.all([poSailings(), irishSailings(), dfdsSailings(env)]);
  const key = (x) => `${x[4].toUpperCase().replace(/^(MS|MV)\s+/, '').replace(/^(P&O|ISLE OF)\s+/, '')}|${Math.round(x[2] / 10)}`;
  const seen = new Set(irish.map(key));
  const out = { operators: ['P&O Ferries', 'Irish Ferries', 'DFDS'], ports: {}, sailings: [] };
  const port = (name) => {
    const p = PO_PORTS[Object.keys(PO_PORTS).find((k) => PO_PORTS[k][0] === name)] || (IF_PORTS[name] && [name, IF_PORTS[name][0], IF_PORTS[name][1]]);
    out.ports[`live:${name}`] = p;
    return `live:${name}`;
  };
  for (const x of [...irish, ...po.filter((x) => !seen.has(key(x)))]) {
    out.sailings.push([IRISH_SHIP.test(x[4]) ? 1 : 0, port(x[0]), port(x[1]), x[2], x[3], `${x[0]} – ${x[1]}`, x[4], x[5]]);
  }
  for (const [a, b, dep, arr] of dfds) {
    out.ports[`dfds:${a[0]}`] = a;
    out.ports[`dfds:${b[0]}`] = b;
    out.sailings.push([2, `dfds:${a[0]}`, `dfds:${b[0]}`, dep, arr, `${a[0]} – ${b[0]}`]);
  }
  out.sailings.sort((x, y) => x[3] - y[3]);
  return out;
}

async function sailings(env) {
  return json(await liveSailingsData(env), 200, { 'Cache-Control': 'public, max-age=600' });
}

// Sea depth at a point, from the EMODnet Bathymetry model (European seas, CC BY 4.0).
async function depth(url) {
  const lat = Number(url.searchParams.get('lat')), lon = Number(url.searchParams.get('lon'));
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90) return json({ error: 'lat and lon please' }, 400);
  const la = lat.toFixed(3), lo = lon.toFixed(3);
  const key = new Request(`https://cache.ship-track/depth?p=${la},${lo}`);
  const hit = await caches.default.match(key);
  if (hit) return hit;
  const d = 0.0005;
  const q = new URLSearchParams({ SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetFeatureInfo', LAYERS: 'emodnet:mean', QUERY_LAYERS: 'emodnet:mean',
    STYLES: '', SRS: 'EPSG:4326', BBOX: `${lo - d},${la - d},${+lo + d},${+la + d}`, WIDTH: '3', HEIGHT: '3', X: '1', Y: '1', INFO_FORMAT: 'application/json' });
  let metres = null;
  try {
    const res = await fetch(`https://ows.emodnet-bathymetry.eu/wms?${q}`, { headers: { 'User-Agent': UA } });
    const v = res.ok ? (await res.json()).features?.[0]?.properties?.Depth : null;
    if (Number.isFinite(v) && v < 0) metres = Math.round(-v * 10) / 10;
  } catch { /* unknown depth */ }
  const out = json({ depth: metres }, 200, { 'Cache-Control': 'public, max-age=2592000' });
  await caches.default.put(key, out.clone());
  return out;
}

function parseOwEta(eta) {
  const m = typeof eta === 'string' && eta.match(/^(\d{2})-(\d{2})\s+(\d{2}):(\d{2})$/);
  return m ? { Month: +m[1], Day: +m[2], Hour: +m[3], Minute: +m[4] } : null;
}

const EXTRA_MAX_VESSELS = 1500;

async function openWatersExtra(box, env, ctx, inside) {
  const owToken = owTokenOf(env);
  const maxArea = owToken ? 36 : 25;
  const span = Math.max(Math.abs(box[2] - box[0]), Math.abs(box[3] - box[1]));
  const step = span > 4 ? 1 : 0.5;
  const qBox = clampBoxArea(box, maxArea, step);
  const maxAge = span > 10 ? '30m' : '3h';
  const qUrl = `${OPENWATERS_VESSELS}?bbox=${qBox.join(',')}&kind=vessel&max_age=${maxAge}`;
  const cache = caches.default;
  const cacheKey = new Request(`https://cache.ship-track/ow/v2?b=${qBox.join(',')}&a=${maxAge}&t=${owToken ? 1 : 0}`);
  let data = null;
  const hit = await cache.match(cacheKey);
  if (hit) {
    data = await hit.json();
  } else {
    const headers = { 'User-Agent': OPENWATERS_UA, 'Accept-Encoding': 'gzip', ...(owToken ? { Authorization: `Bearer ${owToken}` } : {}) };
    const res = await fetch(qUrl, { headers, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`Open Waters answered ${res.status}`);
    const text = await res.text();
    const put = cache.put(cacheKey, new Response(text, { headers: { 'Cache-Control': 'public, max-age=30' } }));
    if (ctx?.waitUntil) ctx.waitUntil(put); else await put;
    data = JSON.parse(text);
  }
  const now = Date.now();
  const kept = [];
  for (const f of data?.features || []) {
    const p = f.properties || {};
    const [lon, lat] = f.geometry?.coordinates || [];
    if (!p.mmsi || !Number.isFinite(lat) || !Number.isFinite(lon) || !inside(lat, lon)) continue;
    const seenMs = typeof p.seen === 'string' ? Date.parse(p.seen) : now;
    const moving = p.sog >= 0.5 && p.nav_status !== 1 && p.nav_status !== 5;
    if (moving && Number.isFinite(seenMs) && now - seenMs > 30 * 60_000) continue;
    kept.push([Number.isFinite(seenMs) ? seenMs : now, f]);
  }
  if (kept.length > EXTRA_MAX_VESSELS) {
    kept.sort((a, b) => b[0] - a[0]);
    kept.length = EXTRA_MAX_VESSELS;
  }
  const messages = [];
  for (const [, f] of kept) {
    const p = f.properties || {};
    const [lon, lat] = f.geometry.coordinates;
    const iso = typeof p.seen === 'string' ? p.seen : new Date().toISOString();
    const timeUtc = `${iso.slice(0, 19).replace('T', ' ')} +0000 UTC`;
    const MetaData = { MMSI: Number(p.mmsi), ShipName: p.name || '', latitude: lat, longitude: lon, time_utc: timeUtc };
    const isB = p.class === 'B';
    const posType = isB ? 'StandardClassBPositionReport' : 'PositionReport';
    messages.push({
      MessageType: posType,
      MetaData,
      Message: {
        [posType]: {
          Latitude: lat,
          Longitude: lon,
          Sog: p.sog ?? null,
          Cog: p.cog ?? null,
          TrueHeading: p.heading ?? null,
          ...(isB ? {} : { NavigationalStatus: p.nav_status ?? null }),
        },
      },
    });
    if (p.name || p.type || p.imo || p.callsign || p.destination || p.draught || p.to_bow || p.length) {
      const dim = (p.to_bow || p.to_stern || p.to_port || p.to_starboard)
        ? { A: p.to_bow || 0, B: p.to_stern || 0, C: p.to_port || 0, D: p.to_starboard || 0 }
        : (p.length && p.beam) ? { A: Math.round(p.length * 0.7), B: Math.round(p.length * 0.3), C: Math.round(p.beam / 2), D: Math.round(p.beam / 2) } : null;
      messages.push({
        MessageType: 'ShipStaticData',
        MetaData,
        Message: {
          ShipStaticData: {
            Name: p.name || '',
            CallSign: p.callsign || '',
            ImoNumber: p.imo || 0,
            Type: p.type || 0,
            Destination: p.destination || '',
            ...(dim ? { Dimension: dim } : {}),
            MaximumStaticDraught: p.draught || 0,
            ...(parseOwEta(p.eta) ? { Eta: parseOwEta(p.eta) } : {}),
          },
        },
      });
    }
  }
  return messages;
}

async function digitrafficExtra(box, ctx, inside) {
  const [s, w, n, e] = box;
  const [as, aw, an, ae] = DIGITRAFFIC_AREA;
  if (n < as || s > an || (w <= e && (e < aw || w > ae))) return [];
  const [locations, vessels] = await Promise.all([
    cachedJson(ctx, `${DIGITRAFFIC}/locations`, 20),
    cachedJson(ctx, `${DIGITRAFFIC}/vessels`, 600),
  ]);
  const details = new Map((Array.isArray(vessels) ? vessels : []).map((v) => [v.mmsi, v]));
  const utc = (ms) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const kept = [];
  for (const f of locations.features || []) {
    const p = f.properties || {};
    const [lon, lat] = f.geometry?.coordinates || [];
    if (!p.mmsi || !inside(lat, lon) || !p.timestampExternal) continue;
    kept.push(f);
  }
  if (kept.length > EXTRA_MAX_VESSELS) {
    kept.sort((a, b) => (b.properties.timestampExternal || 0) - (a.properties.timestampExternal || 0));
    kept.length = EXTRA_MAX_VESSELS;
  }
  const messages = [];
  for (const f of kept) {
    const p = f.properties;
    const [lon, lat] = f.geometry.coordinates;
    const v = details.get(p.mmsi);
    const MetaData = { MMSI: p.mmsi, ShipName: v?.name || '', latitude: lat, longitude: lon, time_utc: utc(p.timestampExternal) };
    messages.push({ MessageType: 'PositionReport', MetaData, Message: { PositionReport: {
      Latitude: lat, Longitude: lon, Sog: p.sog, Cog: p.cog, TrueHeading: p.heading, NavigationalStatus: p.navStat } } });
    if (v) {
      const eta = v.eta || 0;
      messages.push({ MessageType: 'ShipStaticData', MetaData: { ...MetaData, time_utc: utc(v.timestamp || p.timestampExternal) }, Message: { ShipStaticData: {
        Name: v.name, CallSign: v.callSign, ImoNumber: v.imo, Type: v.shipType, Destination: v.destination,
        Dimension: { A: v.referencePointA, B: v.referencePointB, C: v.referencePointC, D: v.referencePointD },
        MaximumStaticDraught: v.draught ? v.draught / 10 : 0,
        Eta: { Month: (eta >> 16) & 15, Day: (eta >> 11) & 31, Hour: (eta >> 6) & 31, Minute: eta & 63 } } } });
    }
  }
  return messages;
}

async function extra(url, env, ctx) {
  const box = (url.searchParams.get('box') || '').split(',').map(Number);
  if (box.length !== 4 || box.some((v) => !Number.isFinite(v))) return json({ error: 'box must be s,w,n,e' }, 400);
  const [s, w, n, e] = box;
  const pad = Math.max(Math.abs(n - s), Math.abs(e - w)) < 2 ? 0.2 : 0;
  const s0 = s - pad, n0 = n + pad, w0 = w - pad, e0 = e + pad;
  const inside = (lat, lon) => lat >= s0 && lat <= n0 && (w <= e ? lon >= w0 && lon <= e0 : lon >= w0 || lon <= e0);
  const [ow, dt] = await Promise.allSettled([
    openWatersExtra(box, env, ctx, inside),
    digitrafficExtra(box, ctx, inside),
  ]);
  const messages = [];
  const sources = [];
  if (ow.status === 'fulfilled' && ow.value.length) { messages.push(...ow.value); sources.push('Open Waters AIS'); }
  if (dt.status === 'fulfilled' && dt.value.length) { messages.push(...dt.value); sources.push('Digitraffic'); }
  return json({ messages, source: sources.join(', ') || 'none' }, 200, { 'Cache-Control': 'public, max-age=20' });
}

function where(request) {
  const cf = request.cf || {};
  return json({
    country: cf.country || null,
    lat: cf.latitude ? Number(cf.latitude) : null,
    lon: cf.longitude ? Number(cf.longitude) : null,
  }, 200, { 'Cache-Control': 'private, no-store' });
}

// ---------- helpers ----------

function clamp(v, a, b) {
  return Math.min(b, Math.max(a, v));
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}
