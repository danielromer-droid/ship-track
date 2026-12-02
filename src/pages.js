// Server-rendered SEO pages for BoatLive:
//   GET /ports          Directory of major UK & European ferry ports
//   GET /ports/:slug    Live departures & arrivals board + map link for a specific port
//   GET /webcams        Directory of live coastal & harbour webcams

const SITE = 'https://boatlive.uk';
const MIN = 60_000;

export const PORT_PAGES = [
  {
    slug: 'dover', name: 'Dover', title: 'Port of Dover', country: 'United Kingdom', region: 'Kent, England',
    lat: 51.1205, lon: 1.3335, zoom: 12, tz: 'Europe/London', mapQuery: 'port=dover',
    match: ['Dover'],
    operators: ['P&O Ferries', 'Irish Ferries', 'DFDS'],
    routes: ['Calais', 'Dunkirk'],
    webcams: ['dover'],
    about: 'Europe’s busiest passenger ferry port, linking Kent with Calais and Dunkirk across the Strait of Dover.',
  },
  {
    slug: 'calais', name: 'Calais', title: 'Port of Calais', country: 'France', region: 'Pas-de-Calais, France',
    lat: 50.9665, lon: 1.8675, zoom: 12, tz: 'Europe/Paris', mapQuery: 'port=calais',
    match: ['Calais'],
    operators: ['P&O Ferries', 'Irish Ferries', 'DFDS'],
    routes: ['Dover'],
    webcams: ['calais'],
    about: 'France’s primary cross-Channel ferry hub, with frequent daily sailings to and from the Port of Dover.',
  },
  {
    slug: 'dunkirk', name: 'Dunkirk', title: 'Port of Dunkirk', country: 'France', region: 'Nord, France',
    lat: 51.0215, lon: 2.1975, zoom: 12, tz: 'Europe/Paris', mapQuery: 'port=dunkirk',
    match: ['Dunkirk', 'Dunkerque'],
    operators: ['DFDS'],
    routes: ['Dover', 'Rosslare'],
    webcams: ['dunkerque'],
    about: 'Major North Sea ferry and cargo port in northern France, serving DFDS routes to Dover and Rosslare.',
  },
  {
    slug: 'portsmouth', name: 'Portsmouth', title: 'Portsmouth International Port', country: 'United Kingdom', region: 'Hampshire, England',
    lat: 50.812, lon: -1.091, zoom: 12, tz: 'Europe/London', mapQuery: 'lat=50.812&lon=-1.091&z=11.5',
    match: ['Portsmouth'],
    operators: ['Brittany Ferries'],
    routes: ['Caen (Ouistreham)', 'Cherbourg', 'Le Havre', 'Saint-Malo', 'Santander', 'Bilbao'],
    webcams: [],
    about: 'Key south-coast UK ferry port on the Solent, with crossings to Normandy, Brittany and northern Spain.',
  },
  {
    slug: 'newhaven', name: 'Newhaven', title: 'Newhaven Ferry Port', country: 'United Kingdom', region: 'East Sussex, England',
    lat: 50.791, lon: 0.056, zoom: 12, tz: 'Europe/London', mapQuery: 'lat=50.791&lon=0.056&z=11.5',
    match: ['Newhaven', 'Newhaven Ferry Terminal'],
    operators: ['DFDS'],
    routes: ['Dieppe'],
    webcams: [],
    about: 'East Sussex Channel port connecting southern England directly with Dieppe in Normandy.',
  },
  {
    slug: 'dieppe', name: 'Dieppe', title: 'Port of Dieppe', country: 'France', region: 'Seine-Maritime, Normandy',
    lat: 49.932, lon: 1.087, zoom: 12, tz: 'Europe/Paris', mapQuery: 'lat=49.932&lon=1.087&z=11.5',
    match: ['Dieppe', 'Dieppe Ferry Terminal'],
    operators: ['DFDS'],
    routes: ['Newhaven'],
    webcams: ['mers-les-bains'],
    about: 'Historic Normandy harbour linking northern France with Newhaven on the English south coast.',
  },
  {
    slug: 'holyhead', name: 'Holyhead', title: 'Holyhead Port', country: 'United Kingdom', region: 'Anglesey, Wales',
    lat: 53.311, lon: -4.627, zoom: 12, tz: 'Europe/London', mapQuery: 'lat=53.311&lon=-4.627&z=11.5',
    match: ['Holyhead'],
    operators: ['Irish Ferries'],
    routes: ['Dublin'],
    webcams: [],
    about: 'Main Irish Sea ferry gateway on Anglesey in North Wales, with frequent crossings to Dublin Port.',
  },
  {
    slug: 'dublin', name: 'Dublin', title: 'Dublin Port', country: 'Ireland', region: 'County Dublin, Ireland',
    lat: 53.347, lon: -6.195, zoom: 12, tz: 'Europe/Dublin', mapQuery: 'lat=53.347&lon=-6.195&z=11.5',
    match: ['Dublin'],
    operators: ['Irish Ferries'],
    routes: ['Holyhead', 'Cherbourg'],
    webcams: [],
    about: 'Ireland’s busiest maritime port, handling passenger and freight ferries to Holyhead and Cherbourg.',
  },
  {
    slug: 'rosslare', name: 'Rosslare', title: 'Rosslare Europort', country: 'Ireland', region: 'County Wexford, Ireland',
    lat: 52.252, lon: -6.334, zoom: 12, tz: 'Europe/Dublin', mapQuery: 'lat=52.252&lon=-6.334&z=11.5',
    match: ['Rosslare'],
    operators: ['Irish Ferries', 'Brittany Ferries', 'DFDS'],
    routes: ['Pembroke', 'Cherbourg', 'Dunkirk', 'Bilbao'],
    webcams: [],
    about: 'Southeastern Ireland’s key ferry port with direct routes to Wales, Normandy, northern France and Spain.',
  },
  {
    slug: 'saint-malo', name: 'Saint-Malo', title: 'Port of Saint-Malo', country: 'France', region: 'Ille-et-Vilaine, Brittany',
    lat: 48.644, lon: -2.017, zoom: 12, tz: 'Europe/Paris', mapQuery: 'lat=48.644&lon=-2.017&z=11.5',
    match: ['Saint-Malo', 'St Malo'],
    operators: ['Brittany Ferries'],
    routes: ['Portsmouth'],
    webcams: ['saint-malo-port'],
    about: 'Walled Breton harbour serving passenger ferries between northern Brittany and Portsmouth.',
  },
  {
    slug: 'cherbourg', name: 'Cherbourg', title: 'Port of Cherbourg', country: 'France', region: 'Manche, Normandy',
    lat: 49.65, lon: -1.617, zoom: 12, tz: 'Europe/Paris', mapQuery: 'lat=49.65&lon=-1.617&z=11.5',
    match: ['Cherbourg'],
    operators: ['Brittany Ferries', 'Irish Ferries'],
    routes: ['Portsmouth', 'Poole', 'Dublin', 'Rosslare'],
    webcams: [],
    about: 'Deep-water Normandy port on the Cotentin Peninsula linking France with southern England and Ireland.',
  },
  {
    slug: 'poole', name: 'Poole', title: 'Port of Poole', country: 'United Kingdom', region: 'Dorset, England',
    lat: 50.706, lon: -1.997, zoom: 12, tz: 'Europe/London', mapQuery: 'lat=50.706&lon=-1.997&z=11.5',
    match: ['Poole'],
    operators: ['Brittany Ferries'],
    routes: ['Cherbourg'],
    webcams: [],
    about: 'Dorset natural harbour offering Channel ferry crossings between southwest England and Cherbourg.',
  },
];

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function fmtCoord(v, pos, neg) {
  return `${Math.abs(v).toFixed(3)}° ${v >= 0 ? pos : neg}`;
}

async function loadCombinedFerries(env, liveSailingsData) {
  const [base, extra] = await Promise.all([
    env.ASSETS.fetch('https://assets.local/data/ferries.json').then((r) => (r.ok ? r.json() : null)).catch(() => null),
    liveSailingsData(env).catch(() => null),
  ]);
  const out = base ? { operators: [...base.operators], ports: { ...base.ports }, sailings: [...base.sailings] }
    : { operators: [], ports: {}, sailings: [] };
  if (extra?.sailings?.length) {
    const op = out.operators.length;
    out.operators.push(...extra.operators);
    Object.assign(out.ports, extra.ports);
    out.sailings = out.sailings.concat(extra.sailings.map((x) => [x[0] + op, ...x.slice(1)]));
  }
  out.sailings.sort((a, b) => a[3] - b[3]);
  return out;
}

async function loadWebcams(env) {
  return env.ASSETS.fetch('https://assets.local/data/webcams.json').then((r) => (r.ok ? r.json() : [])).catch(() => []);
}

function portMatches(portDef, label) {
  if (!label) return false;
  const low = label.toLowerCase();
  return portDef.match.some((m) => m.toLowerCase() === low);
}

function getPortRows(ferries, portDef, now, leaving, limit = 14) {
  const seen = new Set();
  return ferries.sailings
    .filter((x) => {
      const pName = ferries.ports[leaving ? x[1] : x[2]]?.[0];
      const t = (leaving ? x[3] : x[4]) * MIN;
      return portMatches(portDef, pName) && t > now - 30 * MIN && t < now + 36 * 3_600_000;
    })
    .sort((a, b) => (leaving ? a[3] - b[3] : a[4] - b[4]))
    .filter((x) => {
      const k = `${leaving ? x[3] : x[4]}|${x[6] || x[0]}`;
      return !seen.has(k) && seen.add(k);
    })
    .slice(0, limit);
}

function renderScheduleTable(ferries, portDef, rows, now, leaving) {
  if (!rows.length) {
    return `<p class="empty">No scheduled ${leaving ? 'departures' : 'arrivals'} published for the next 36 hours.</p>`;
  }
  const timeFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: portDef.tz });
  const dayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: portDef.tz });
  const today = dayFmt.format(now);
  return `<table class="tbl"><thead><tr><th>Time</th><th>${leaving ? 'Destination' : 'Origin'}</th><th>Status</th></tr></thead><tbody>${rows.map((x) => {
    const dep = x[3] * MIN, arr = x[4] * MIN, when = leaving ? dep : arr;
    const [label, cls] = x[7] === 'Delayed' ? ['Delayed', 'late']
      : now >= arr ? ['Arrived', 'done']
      : now >= dep ? (leaving ? ['Departed', 'done'] : ['At sea', 'sea'])
      : ['On time', ''];
    const other = ferries.ports[leaving ? x[2] : x[1]]?.[0] || '';
    const dLabel = dayFmt.format(when);
    const meta = [x[6], ferries.operators[x[0]]].filter(Boolean).join(' · ');
    return `<tr>
      <td class="t">${timeFmt.format(when)}${dLabel !== today ? `<small>${esc(dLabel)}</small>` : ''}</td>
      <td class="dest"><strong>${leaving ? 'to' : 'from'} ${esc(other)}</strong><small>${esc(meta)}</small></td>
      <td class="st"><span class="pill ${cls}">${label}</span></td>
    </tr>`;
  }).join('')}</tbody></table>`;
}

function pageShell({ title, description, canonical, activeNav, jsonLd, body }) {
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="BoatLive">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(canonical)}">
  <meta property="og:image" content="${SITE}/icons/og-card.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  <meta name="twitter:image" content="${SITE}/icons/og-card.png">
  <meta name="theme-color" content="#0f6e8c">
  <link rel="icon" href="/icons/icon.svg" type="image/svg+xml">
  <link rel="apple-touch-icon" href="/icons/icon-180.png">
  <link rel="manifest" href="/manifest.webmanifest">
  <script>
    try { var t = localStorage.getItem('theme'); if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t; } catch (e) {}
  </script>
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@500;600&family=IBM+Plex+Sans:wght@400;500;600;700&display=swap">
  <link rel="stylesheet" href="/pages.css">
  <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
</head>
<body>
  <header class="topbar">
    <div class="topbar-in">
      <a class="brand" href="/" aria-label="BoatLive live ship map">
        <img src="/icons/icon.svg" width="30" height="30" alt="">
        <span>BoatLive</span>
      </a>
      <nav class="topnav" aria-label="Primary">
        <a href="/">Live map</a>
        <a href="/ports"${activeNav === 'ports' ? ' aria-current="page"' : ''}>Ferry ports</a>
        <a href="/webcams"${activeNav === 'webcams' ? ' aria-current="page"' : ''}>Webcams</a>
        <button type="button" id="theme-btn" class="theme-toggle" aria-label="Switch light or dark theme" title="Switch theme">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18z" fill="currentColor"/><circle cx="12" cy="12" r="9"/></svg>
        </button>
      </nav>
    </div>
  </header>
  <main class="wrap">
    ${body}
    <footer class="foot">
      <span>BoatLive · Free live AIS ship map, ferry boards and coastal webcams.</span>
      <nav class="foot-links" aria-label="Footer">
        <a href="/">Live ship map</a>
        <a href="/ports">Ferry ports</a>
        <a href="/webcams">Coastal webcams</a>
        <a href="https://trainlive.cc" target="_blank" rel="noopener">TrainLive</a>
      </nav>
    </footer>
  </main>
  <script>
    (function () {
      var btn = document.getElementById('theme-btn');
      if (!btn) return;
      btn.addEventListener('click', function () {
        var cur = document.documentElement.dataset.theme;
        var dark = cur === 'dark' || (!cur && matchMedia('(prefers-color-scheme: dark)').matches);
        var next = dark ? 'light' : 'dark';
        document.documentElement.dataset.theme = next;
        try { localStorage.setItem('theme', next); } catch (e) {}
      });
    })();
  </script>
</body>
</html>`;
}

export async function renderPortsIndex(env, liveSailingsData) {
  const ferries = await loadCombinedFerries(env, liveSailingsData);
  const now = Date.now();
  const cards = PORT_PAGES.map((p) => {
    const deps = getPortRows(ferries, p, now, true, 24).length;
    const arrs = getPortRows(ferries, p, now, false, 24).length;
    const summary = deps || arrs ? `${deps} departures · ${arrs} arrivals` : 'Live AIS map coverage';
    return `<a class="tile" href="/ports/${p.slug}">
      <div class="tile-top"><h3>${esc(p.title)}</h3><span class="region">${esc(p.country)}</span></div>
      <p>${esc(p.about)}</p>
      <div class="tile-foot"><span>${esc(summary)}</span><span class="go">View board →</span></div>
    </a>`;
  }).join('');

  const html = pageShell({
    title: 'UK & European Ferry Ports – Live Departures & Arrivals | BoatLive',
    description: 'Live ferry departure and arrival boards for Dover, Calais, Dunkirk, Portsmouth, Newhaven, Dieppe, Holyhead, Dublin, Rosslare, Saint-Malo, Cherbourg and Poole on BoatLive.',
    canonical: `${SITE}/ports`,
    activeNav: 'ports',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'BoatLive', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: 'Ferry ports', item: `${SITE}/ports` },
          ],
        },
        {
          '@type': 'ItemList',
          name: 'UK & European Ferry Ports',
          itemListElement: PORT_PAGES.map((p, i) => ({
            '@type': 'ListItem', position: i + 1, name: p.title, url: `${SITE}/ports/${p.slug}`,
          })),
        },
      ],
    },
    body: `
      <ol class="crumbs"><li><a href="/">Live map</a></li><li>Ferry ports</li></ol>
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow">Live ferry boards</div>
          <h1>UK &amp; European Ferry Ports</h1>
          <p>Check upcoming departures, arrivals and operator status across the English Channel, Irish Sea and Normandy, then track every ferry live on the BoatLive AIS map.</p>
        </div>
        <a class="cta" href="/?port=channel">Open Channel map →</a>
      </section>
      <div class="grid">${cards}</div>
    `,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  });
}

export async function renderPortPage(slug, env, liveSailingsData) {
  const portDef = PORT_PAGES.find((p) => p.slug === slug);
  if (!portDef) return null;
  const [ferries, webcams] = await Promise.all([
    loadCombinedFerries(env, liveSailingsData),
    loadWebcams(env),
  ]);
  const now = Date.now();
  const deps = getPortRows(ferries, portDef, now, true, 14);
  const arrs = getPortRows(ferries, portDef, now, false, 14);
  const portCams = webcams.filter((c) => portDef.webcams.includes(c.id));
  const otherPorts = PORT_PAGES.filter((p) => p.slug !== portDef.slug).slice(0, 6);

  const camSection = portCams.length ? `
    <h2 class="section-h">Live webcam at ${esc(portDef.name)}</h2>
    <div class="grid">${portCams.map((c) => `
      <a class="tile" href="/?cam=${esc(c.id)}">
        <div class="tile-top"><h3>${esc(c.name)}</h3><span class="cam-badge">Live</span></div>
        <p>${esc(c.about || '')}</p>
        <div class="tile-foot"><span>${esc(c.place || '')}</span><span class="go">Watch on live map →</span></div>
      </a>`).join('')}</div>` : '';

  const html = pageShell({
    title: `${portDef.title} Live Ferry Departures & Arrivals | BoatLive`,
    description: `Live ferry departures, arrivals and ship positions at ${portDef.title} (${portDef.region}). Track ${portDef.operators.join(', ')} crossings to ${portDef.routes.join(', ')} live on BoatLive.`,
    canonical: `${SITE}/ports/${portDef.slug}`,
    activeNav: 'ports',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'BoatLive', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: 'Ferry ports', item: `${SITE}/ports` },
            { '@type': 'ListItem', position: 3, name: portDef.title, item: `${SITE}/ports/${portDef.slug}` },
          ],
        },
        {
          '@type': 'CivicStructure',
          name: portDef.title,
          description: portDef.about,
          url: `${SITE}/ports/${portDef.slug}`,
          geo: { '@type': 'GeoCoordinates', latitude: portDef.lat, longitude: portDef.lon },
        },
      ],
    },
    body: `
      <ol class="crumbs"><li><a href="/">Live map</a></li><li><a href="/ports">Ferry ports</a></li><li>${esc(portDef.title)}</li></ol>
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow">Live board · ${esc(portDef.region)}</div>
          <h1>${esc(portDef.title)} Departures &amp; Arrivals</h1>
          <p>${esc(portDef.about)}</p>
          <div class="meta-row">
            <strong>Operators:</strong> ${esc(portDef.operators.join(', '))}
            <span>·</span>
            <strong>Routes:</strong> ${esc(portDef.routes.join(', '))}
            <span>·</span>
            <span>${fmtCoord(portDef.lat, 'N', 'S')}, ${fmtCoord(portDef.lon, 'E', 'W')}</span>
          </div>
        </div>
        <a class="cta" href="/?${esc(portDef.mapQuery)}">Track ships live at ${esc(portDef.name)} →</a>
      </section>

      <section class="boards" aria-label="Ferry timetables">
        <article class="card">
          <div class="card-head"><h2>Departures from ${esc(portDef.name)}</h2><span class="tz">Local time</span></div>
          ${renderScheduleTable(ferries, portDef, deps, now, true)}
          <p class="footnote">Scheduled times and latest operator status, separate from live AIS ship positions.</p>
        </article>
        <article class="card">
          <div class="card-head"><h2>Arrivals at ${esc(portDef.name)}</h2><span class="tz">Local time</span></div>
          ${renderScheduleTable(ferries, portDef, arrs, now, false)}
          <p class="footnote">Times shown in ${esc(portDef.tz.replace('_', ' '))}. Always confirm with your ferry operator before travelling.</p>
        </article>
      </section>

      ${camSection}

      <h2 class="section-h">Other ferry ports</h2>
      <div class="grid">${otherPorts.map((p) => `
        <a class="tile" href="/ports/${p.slug}">
          <div class="tile-top"><h3>${esc(p.title)}</h3><span class="region">${esc(p.country)}</span></div>
          <p>${esc(p.routes.join(', '))} · ${esc(p.operators.join(', '))}</p>
          <div class="tile-foot"><span>${esc(p.region)}</span><span class="go">View board →</span></div>
        </a>`).join('')}</div>
    `,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
    },
  });
}

export async function renderWebcamsPage(env) {
  const webcams = await loadWebcams(env);
  const cards = webcams.map((c) => {
    const media = c.youtube
      ? `<img src="https://i.ytimg.com/vi/${esc(c.youtube)}/hqdefault.jpg" alt="Preview of ${esc(c.name)} live coastal webcam" loading="lazy" width="480" height="360">`
      : c.image
        ? `<img src="${esc(c.image)}" alt="Latest view from ${esc(c.name)} coastal webcam" loading="lazy" referrerpolicy="no-referrer">`
        : '<div class="cam-ph" aria-hidden="true"><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="13" height="10" rx="2"/><path d="M16 11l5-3v8l-5-3z"/></svg></div>';
    const thumb = `<div class="cam-thumb">${media}<div class="play"><span>▶ ${c.image ? 'View on live map' : 'Watch on live map'}</span></div></div>`;
    return `<a class="tile" href="/?cam=${esc(c.id)}">
      ${thumb}
      <div class="tile-top"><h3>${esc(c.name)}</h3><span class="cam-badge">${c.image ? 'Latest' : 'Live'}</span></div>
      <p>${esc(c.about || '')}</p>
      <div class="tile-foot"><span>${esc(c.place || '')}</span><span class="go">Open →</span></div>
    </a>`;
  }).join('');

  const html = pageShell({
    title: 'Live Coastal & Harbour Webcams – UK & France | BoatLive',
    description: 'Watch live harbour and beach webcams alongside real-time AIS ship traffic in Dover, Calais, Dunkirk, Saint-Malo, Normandy, Brittany and the French Riviera on BoatLive.',
    canonical: `${SITE}/webcams`,
    activeNav: 'webcams',
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'BreadcrumbList',
          itemListElement: [
            { '@type': 'ListItem', position: 1, name: 'BoatLive', item: `${SITE}/` },
            { '@type': 'ListItem', position: 2, name: 'Coastal webcams', item: `${SITE}/webcams` },
          ],
        },
        {
          '@type': 'ItemList',
          name: 'Live Coastal & Harbour Webcams',
          itemListElement: webcams.map((c, i) => ({
            '@type': 'ListItem', position: i + 1, name: `${c.name} (${c.place})`, url: `${SITE}/?cam=${c.id}`,
          })),
        },
      ],
    },
    body: `
      <ol class="crumbs"><li><a href="/">Live map</a></li><li>Coastal webcams</li></ol>
      <section class="hero">
        <div class="hero-copy">
          <div class="eyebrow">${webcams.length} coastal cameras</div>
          <h1>Live Harbour &amp; Coastal Webcams</h1>
          <p>Watch ships, ferries and marinas live along the English Channel, Normandy, Brittany and the Mediterranean — paired directly with real-time AIS positions on the BoatLive map.</p>
        </div>
        <a class="cta" href="/">Open live ship map →</a>
      </section>
      <div class="grid">${cards}</div>
    `,
  });

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=1800, stale-while-revalidate=3600',
    },
  });
}
