/* ═══════════════════════════════════════════════════════════════════════
   KANYAKUMARI SMART TOURISM — script.js
   ═══════════════════════════════════════════════════════════════════════ */

'use strict';

// ── State ─────────────────────────────────────────────────────────────────
let places        = [];
let edges         = [];
let analyticsData = null;
let markers       = {};          // id → L.Marker
let edgeLines     = [];          // all edge polylines
let routeLines    = [];          // active route polylines
let activeId      = null;
let showEdges     = true;
let activeFilter  = 'All';
let searchQuery   = '';
let charts        = {};

// Category → hex color
const CAT_COLOR = {
  Historical: '#64b5f6',
  Temple:     '#ffb347',
  Nature:     '#4caf7d',
  Heritage:   '#b39ddb',
  Education:  '#ffd166',
};

// ── Map init ──────────────────────────────────────────────────────────────
const map = L.map('map', {
  center: [8.2, 77.45],
  zoom: 11,
  zoomControl: false,
});

L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '© OpenStreetMap contributors',
  maxZoom: 18,
}).addTo(map);

L.control.zoom({ position: 'bottomright' }).addTo(map);

// ── Helpers ────────────────────────────────────────────────────────────────
function toast(msg, dur = 2600) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), dur);
}

function getCatColor(cat) { return CAT_COLOR[cat] || '#90caf9'; }

function createMarkerIcon(cat, selected = false, neighbor = false) {
  const color = selected ? '#ff4444'
              : neighbor  ? '#4caf7d'
              : getCatColor(cat);
  const size = selected ? 22 : 16;
  return L.divIcon({
    className: '',
    html: `<div style="
      width:${size}px;height:${size}px;
      background:${color};
      border:2px solid rgba(255,255,255,.7);
      border-radius:50% 50% 50% 0;
      transform:rotate(-45deg);
      box-shadow:0 2px 8px rgba(0,0,0,.5);
      ${selected ? 'animation:pulse-ring 1.6s ease-out infinite;' : ''}
    "></div>`,
    iconSize: [size, size],
    iconAnchor: [size/2, size],
    popupAnchor: [0, -size],
  });
}

// ── Build marker popup ─────────────────────────────────────────────────────
function buildPopup(p) {
  return `<div class="popup-name">${p.name}</div>
          <div class="popup-cat">${p.category}</div>`;
}

// ── Render edge lines ──────────────────────────────────────────────────────
function drawEdges() {
  edgeLines.forEach(l => map.removeLayer(l));
  edgeLines = [];
  if (!showEdges) return;
  edges.forEach(e => {
    const line = L.polyline(
      [[e.source_lat, e.source_lon], [e.target_lat, e.target_lon]],
      { color: 'rgba(0,201,228,0.18)', weight: 1.5, dashArray: '4 6' }
    ).addTo(map);
    edgeLines.push(line);
  });
}

// ── Highlight selected + neighbors ────────────────────────────────────────
function highlightSelection(id) {
  const place = places.find(p => p.id === id);
  if (!place) return;
  const neighborIds = new Set(place.neighbors.map(n => n.id));

  places.forEach(p => {
    if (!markers[p.id]) return;
    const sel  = p.id === id;
    const neigh = neighborIds.has(p.id);
    markers[p.id].setIcon(createMarkerIcon(p.category, sel, neigh));
    markers[p.id].setZIndexOffset(sel ? 1000 : neigh ? 500 : 0);
  });
}

function resetMarkers() {
  places.forEach(p => {
    if (markers[p.id]) markers[p.id].setIcon(createMarkerIcon(p.category));
  });
}

// ── Place list rendering ───────────────────────────────────────────────────
function renderList() {
  const list = document.getElementById('place-list');
  list.innerHTML = '';
  const filtered = places.filter(p => {
    const catOk = activeFilter === 'All' || p.category === activeFilter;
    const nameOk = p.name.toLowerCase().includes(searchQuery.toLowerCase());
    return catOk && nameOk;
  });
  filtered.forEach(p => {
    const item = document.createElement('div');
    item.className = 'place-item' + (p.id === activeId ? ' active' : '');
    item.innerHTML = `
      <div class="place-dot bg-${p.category}" style="background:${getCatColor(p.category)}"></div>
      <div class="place-item-info">
        <div class="place-item-name">${p.name}</div>
        <div class="place-item-cat">${p.category}</div>
      </div>`;
    item.addEventListener('click', () => openPlace(p.id));
    list.appendChild(item);
  });
}

// ── Open place detail ──────────────────────────────────────────────────────
function openPlace(id) {
  activeId = id;
  const p = places.find(x => x.id === id);
  if (!p) return;

  // Fly to place
  map.flyTo([p.lat, p.lon], 13, { duration: 1.2 });
  highlightSelection(id);
  renderList();

  // Build detail panel
  const panel = document.getElementById('detail-panel');
  panel.classList.add('open');

  document.getElementById('dp-cat').textContent  = p.category;
  document.getElementById('dp-cat').className    = `detail-cat-badge bg-${p.category}`;
  document.getElementById('dp-cat').style.background = getCatColor(p.category);
  document.getElementById('dp-cat').style.color  = '#070d1a';
  document.getElementById('dp-name').textContent = p.name;
  document.getElementById('dp-desc').textContent = p.description;

  // Centrality bars
  const maxDeg = Math.max(...places.map(x => x.degree_centrality));
  const maxBet = Math.max(...places.map(x => x.betweenness_centrality));
  const maxClo = Math.max(...places.map(x => x.closeness_centrality));

  setBar('bar-degree',      p.degree_centrality,      maxDeg, '#64b5f6');
  setBar('bar-betweenness', p.betweenness_centrality,  maxBet, '#ffb347');
  setBar('bar-closeness',   p.closeness_centrality,    maxClo, '#4caf7d');

  document.getElementById('val-degree').textContent      = p.degree_centrality.toFixed(4);
  document.getElementById('val-betweenness').textContent = p.betweenness_centrality.toFixed(4);
  document.getElementById('val-closeness').textContent   = p.closeness_centrality.toFixed(4);

  // Neighbors
  const nbWrap = document.getElementById('dp-neighbors');
  nbWrap.innerHTML = '';
  p.neighbors.slice(0, 8).forEach(n => {
    const chip = document.createElement('span');
    chip.className = 'neighbor-chip';
    chip.innerHTML = `<span style="color:${getCatColor(n.category)}">●</span> ${n.name} <span class="neighbor-dist">${n.distance_km} km</span>`;
    chip.addEventListener('click', () => openPlace(n.id));
    nbWrap.appendChild(chip);
  });
}

function setBar(id, val, max, color) {
  const el = document.getElementById(id);
  const pct = max > 0 ? (val / max) * 100 : 0;
  el.style.width = '0%';
  el.style.background = color;
  setTimeout(() => { el.style.width = pct + '%'; }, 80);
}

// ── Analytics panel ────────────────────────────────────────────────────────
function buildCharts() {
  if (!analyticsData) return;
  const { labels, degree, betweenness, closeness, top3, hidden_gems } = analyticsData;

  const opts = (label, color) => ({
    type: 'bar',
    data: {
      labels,
      datasets: [{
        label,
        data: degree,       // overridden per chart
        backgroundColor: color + 'aa',
        borderColor: color,
        borderWidth: 1,
        borderRadius: 4,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: {
          ticks: { color: '#6d8cad', font: { size: 8 }, maxRotation: 60 },
          grid: { color: '#1a3050' }
        },
        y: {
          ticks: { color: '#6d8cad', font: { size: 9 } },
          grid: { color: '#1a3050' }
        }
      }
    }
  });

  // Degree chart
  if (charts.deg) charts.deg.destroy();
  const ctxD = document.getElementById('chart-degree').getContext('2d');
  const cfgD = opts('Degree Centrality', '#64b5f6');
  cfgD.data.datasets[0].data = degree;
  charts.deg = new Chart(ctxD, cfgD);

  // Betweenness chart
  if (charts.bet) charts.bet.destroy();
  const ctxB = document.getElementById('chart-betweenness').getContext('2d');
  const cfgB = opts('Betweenness Centrality', '#ffb347');
  cfgB.data.datasets[0].data = betweenness;
  charts.bet = new Chart(ctxB, cfgB);

  // Closeness chart
  if (charts.clo) charts.clo.destroy();
  const ctxC = document.getElementById('chart-closeness').getContext('2d');
  const cfgC = opts('Closeness Centrality', '#4caf7d');
  cfgC.data.datasets[0].data = closeness;
  charts.clo = new Chart(ctxC, cfgC);

  // Top 3
  const top3El = document.getElementById('top3-list');
  top3El.innerHTML = top3.map((t, i) => `
    <div class="insight-item">
      <div class="insight-rank">${i+1}</div>
      <div style="flex:1">${t.name}</div>
      <div style="font-size:.7rem;color:#6d8cad">${t.score.toFixed(3)}</div>
    </div>`).join('');

  // Hidden gems
  const gemsEl = document.getElementById('gems-list');
  gemsEl.innerHTML = hidden_gems.map((g, i) => `
    <div class="insight-item">
      <div class="insight-rank">${i+1}</div>
      <div style="flex:1">${g.name}</div>
      <div style="font-size:.7rem;color:#6d8cad">${g.score.toFixed(3)}</div>
    </div>`).join('');
}

// ── Route: shortest path ────────────────────────────────────────────────────
async function findRoute() {
  const src = +document.getElementById('route-src').value;
  const dst = +document.getElementById('route-dst').value;
  if (!src || !dst || src === dst) { toast('Please select two different places.'); return; }

  routeLines.forEach(l => map.removeLayer(l));
  routeLines = [];

  const res = await fetch(`/api/shortest_path/${src}/${dst}`);
  if (!res.ok) { toast('No path found between selected places.'); return; }
  const data = await res.json();

  const latlngs = data.path.map(p => [p.lat, p.lon]);
  const line = L.polyline(latlngs, {
    color: '#ff7043',
    weight: 4,
    dashArray: null,
    opacity: .9,
  }).addTo(map);
  routeLines.push(line);

  // Animate dashes
  let offset = 0;
  const animLine = L.polyline(latlngs, {
    color: '#ffffff',
    weight: 2,
    opacity: .5,
    dashArray: '6 10',
    dashOffset: '0',
  }).addTo(map);
  routeLines.push(animLine);
  const animId = setInterval(() => {
    offset -= 2;
    animLine.setStyle({ dashOffset: offset + 'px' });
  }, 60);
  setTimeout(() => clearInterval(animId), 6000);

  map.fitBounds(line.getBounds(), { padding: [60, 60] });

  const resultEl = document.getElementById('route-result');
  resultEl.style.display = 'block';
  resultEl.innerHTML = `✓ ${data.hops} stops · ${data.total_distance_km} km total<br>
    <span style="color:#6d8cad;font-size:.72rem">${data.path.map(p => p.name).join(' → ')}</span>`;
}

function clearRoute() {
  routeLines.forEach(l => map.removeLayer(l));
  routeLines = [];
  document.getElementById('route-result').style.display = 'none';
}

// ── Category filter buttons ────────────────────────────────────────────────
function initFilters() {
  const cats = ['All', ...new Set(places.map(p => p.category))];
  const wrap = document.getElementById('cat-filters');
  wrap.innerHTML = '';
  cats.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = 'cat-btn' + (cat === activeFilter ? ' active' : '');
    btn.dataset.cat = cat;
    btn.textContent = cat;
    btn.addEventListener('click', () => {
      activeFilter = cat;
      document.querySelectorAll('.cat-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');

      // Toggle marker visibility
      places.forEach(p => {
        if (!markers[p.id]) return;
        if (cat === 'All' || p.category === cat) {
          markers[p.id].addTo(map);
        } else {
          map.removeLayer(markers[p.id]);
        }
      });
      renderList();
    });
    wrap.appendChild(btn);
  });
}

// ── Populate route dropdowns ───────────────────────────────────────────────
function populateRouteSelects() {
  const srcEl = document.getElementById('route-src');
  const dstEl = document.getElementById('route-dst');
  places.forEach(p => {
    [srcEl, dstEl].forEach(sel => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      sel.appendChild(opt);
    });
  });
}

// ── Main init ─────────────────────────────────────────────────────────────
async function init() {
  // Fetch all data in parallel
  const [placesRes, edgesRes, analyticsRes] = await Promise.all([
    fetch('/api/places'),
    fetch('/api/edges'),
    fetch('/api/analytics'),
  ]);
  places        = await placesRes.json();
  edges         = await edgesRes.json();
  analyticsData = await analyticsRes.json();

  // Draw edge lines
  drawEdges();

  // Create markers
  places.forEach(p => {
    const marker = L.marker([p.lat, p.lon], {
      icon: createMarkerIcon(p.category),
    })
      .bindPopup(buildPopup(p), { closeButton: false, className: 'kk-popup' })
      .addTo(map);

    marker.on('click', () => openPlace(p.id));
    marker.on('mouseover', function () { this.openPopup(); });
    marker.on('mouseout', function () { this.closePopup(); });
    markers[p.id] = marker;
  });

  initFilters();
  populateRouteSelects();
  renderList();

  // Search
  document.getElementById('search-input').addEventListener('input', e => {
    searchQuery = e.target.value;
    renderList();
  });

  // Toggle edges
  document.getElementById('btn-edges').addEventListener('click', function () {
    showEdges = !showEdges;
    this.classList.toggle('active', showEdges);
    drawEdges();
  });

  // Analytics
  document.getElementById('btn-analytics').addEventListener('click', () => {
    document.getElementById('analytics-panel').classList.add('show');
    buildCharts();
  });
  document.getElementById('analytics-close').addEventListener('click', () => {
    document.getElementById('analytics-panel').classList.remove('show');
  });

  // Detail close
  document.getElementById('detail-close').addEventListener('click', () => {
    document.getElementById('detail-panel').classList.remove('open');
    resetMarkers();
    activeId = null;
    renderList();
  });

  // Route buttons
  document.getElementById('btn-find-route').addEventListener('click', findRoute);
  document.getElementById('btn-clear-route').addEventListener('click', clearRoute);

  // Hide loading
  const loading = document.getElementById('loading');
  loading.classList.add('hide');
  setTimeout(() => loading.remove(), 600);
}

document.addEventListener('DOMContentLoaded', init);
