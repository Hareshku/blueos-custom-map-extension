/* ═══════════════════════════════════════════════════════════════
   BlueOS Custom Map Extension — Frontend Logic
   ═══════════════════════════════════════════════════════════════ */

'use strict';

// ─── State ────────────────────────────────────────────────────────────────────
let maps        = [];
let activeLayers = {};          // id → Leaflet layer
let activeMapId  = null;
let previewLayer = null;
let currentType  = 'xyz';
let baseLayers   = {};

// ─── Map Init ─────────────────────────────────────────────────────────────────
const map = L.map('map', { zoomControl: true }).setView([0, 0], 2);

baseLayers.osm = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
  attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  maxZoom: 19,
}).addTo(map);

baseLayers.satellite = L.tileLayer(
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
  attribution: '© Esri, Maxar, Earthstar Geographics',
  maxZoom: 19,
});

let currentBase = 'osm';

// ─── Base Layer Toggle ────────────────────────────────────────────────────────
function toggleBaseLayer(name) {
  if (currentBase === name) return;
  map.removeLayer(baseLayers[currentBase]);
  map.addLayer(baseLayers[name]);
  currentBase = name;
  showToast(`Switched to ${name === 'osm' ? 'OpenStreetMap' : 'Satellite'} base layer`);
}

// ─── API Helpers ──────────────────────────────────────────────────────────────
async function apiFetch(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(err.detail || res.statusText);
  }
  return res.status === 204 ? null : res.json();
}

// ─── Load & Render Map List ───────────────────────────────────────────────────
async function loadMaps() {
  try {
    maps = await apiFetch('/api/maps');
    renderMapList();
  } catch (e) {
    showToast('Failed to load maps: ' + e.message, 'error');
  }
}

function renderMapList() {
  const container = document.getElementById('mapList');
  document.getElementById('mapCount').textContent = maps.length;

  if (!maps.length) {
    container.innerHTML = `
      <div class="empty-state">
        <i class="mdi mdi-map-outline"></i>
        <p>No map sources yet.</p>
        <p>Click <strong>Add Map Source</strong> to get started.</p>
      </div>`;
    return;
  }

  container.innerHTML = maps.map(m => `
    <div class="map-card ${m.enabled ? '' : 'disabled'} ${activeMapId === m.id ? 'active' : ''}"
         id="card-${m.id}" onclick="selectMap('${m.id}')">
      <div class="card-top">
        <div class="card-name">${escHtml(m.name)}</div>
        <span class="card-type type-${m.type}">${m.type.toUpperCase()}</span>
      </div>
      <div class="card-url" title="${escHtml(m.url)}">${escHtml(m.url)}</div>
      ${m.description ? `<div class="card-desc">${escHtml(m.description)}</div>` : ''}
      <div class="card-actions">
        <button class="icon-btn ${m.enabled ? 'active-btn' : ''}"
                onclick="event.stopPropagation(); toggleMap('${m.id}')"
                title="${m.enabled ? 'Disable' : 'Enable'}">
          <i class="mdi mdi-eye${m.enabled ? '' : '-off'}"></i>
        </button>
        <button class="icon-btn" onclick="event.stopPropagation(); openEditModal('${m.id}')" title="Edit">
          <i class="mdi mdi-pencil"></i>
        </button>
        <button class="icon-btn danger" onclick="event.stopPropagation(); deleteMap('${m.id}')" title="Delete">
          <i class="mdi mdi-delete"></i>
        </button>
      </div>
    </div>
  `).join('');

  // Sync Leaflet layers
  syncLayers();
}

// ─── Leaflet Layer Sync ───────────────────────────────────────────────────────
function syncLayers() {
  // Remove layers for deleted / disabled maps
  for (const id of Object.keys(activeLayers)) {
    const m = maps.find(x => x.id === id);
    if (!m || !m.enabled) {
      map.removeLayer(activeLayers[id]);
      delete activeLayers[id];
    }
  }
  // Add layers for enabled maps
  for (const m of maps) {
    if (m.enabled && !activeLayers[m.id]) {
      const layer = buildLeafletLayer(m);
      if (layer) {
        layer.addTo(map);
        activeLayers[m.id] = layer;
      }
    }
  }
}

function buildLeafletLayer(m) {
  try {
    let url = m.url;
    if (m.api_key) url = url.includes('?') ? `${url}&key=${m.api_key}` : `${url}?key=${m.api_key}`;

    switch (m.type) {
      case 'xyz':
        return L.tileLayer(url, {
          attribution: m.attribution || '',
          minZoom: m.min_zoom,
          maxZoom: m.max_zoom,
          opacity: m.opacity,
        });
      case 'wms':
        return L.tileLayer.wms(url, {
          layers: m.wms_layers || '',
          format: m.wms_format || 'image/png',
          transparent: true,
          attribution: m.attribution || '',
          minZoom: m.min_zoom,
          maxZoom: m.max_zoom,
          opacity: m.opacity,
        });
      case 'wmts':
        return L.tileLayer(url, {
          attribution: m.attribution || '',
          minZoom: m.min_zoom,
          maxZoom: m.max_zoom,
          opacity: m.opacity,
        });
      case 'geojson':
        // For GeoJSON we fetch the URL and add via L.geoJSON
        const gjLayer = L.geoJSON(null, { style: { color: '#2196F3', weight: 2 } });
        gjLayer.addTo(map);
        fetch(url)
          .then(r => r.json())
          .then(data => gjLayer.addData(data))
          .catch(() => showToast(`Could not load GeoJSON for "${m.name}"`, 'error'));
        return gjLayer;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

// ─── Select Map ───────────────────────────────────────────────────────────────
function selectMap(id) {
  activeMapId = id;
  const m = maps.find(x => x.id === id);
  if (!m) return;

  // Update info overlay
  const overlay = document.getElementById('mapInfo');
  document.getElementById('infoName').textContent = m.name;
  const badge = document.getElementById('infoType');
  badge.textContent = m.type.toUpperCase();
  badge.className = `info-type-badge card-type type-${m.type}`;
  document.getElementById('infoAttrib').textContent = m.attribution || '';
  overlay.style.display = 'flex';

  // Highlight card
  document.querySelectorAll('.map-card').forEach(c => c.classList.remove('active'));
  const card = document.getElementById(`card-${id}`);
  if (card) card.classList.add('active');
}

// ─── Toggle Enable ────────────────────────────────────────────────────────────
async function toggleMap(id) {
  try {
    const result = await apiFetch(`/api/maps/${id}/toggle`, { method: 'PATCH' });
    const m = maps.find(x => x.id === id);
    if (m) m.enabled = result.enabled;
    renderMapList();
    showToast(`Map ${result.enabled ? 'enabled' : 'disabled'}`, 'success');
  } catch (e) {
    showToast('Toggle failed: ' + e.message, 'error');
  }
}

// ─── Delete Map ───────────────────────────────────────────────────────────────
async function deleteMap(id) {
  const m = maps.find(x => x.id === id);
  if (!confirm(`Delete map source "${m?.name}"?`)) return;
  try {
    await apiFetch(`/api/maps/${id}`, { method: 'DELETE' });
    if (activeLayers[id]) { map.removeLayer(activeLayers[id]); delete activeLayers[id]; }
    if (activeMapId === id) {
      activeMapId = null;
      document.getElementById('mapInfo').style.display = 'none';
    }
    await loadMaps();
    showToast('Map source deleted', 'success');
  } catch (e) {
    showToast('Delete failed: ' + e.message, 'error');
  }
}

// ─── Modal Open/Close ─────────────────────────────────────────────────────────
function openAddModal() {
  document.getElementById('modalTitle').textContent = 'Add Map Source';
  document.getElementById('mapForm').reset();
  document.getElementById('editId').value = '';
  document.getElementById('opacityVal').textContent = '1';
  switchType('xyz');
  openModal();
}

function openEditModal(id) {
  const m = maps.find(x => x.id === id);
  if (!m) return;
  document.getElementById('modalTitle').textContent = 'Edit Map Source';
  document.getElementById('editId').value = m.id;
  document.getElementById('mapName').value    = m.name;
  document.getElementById('mapUrl').value     = m.url;
  document.getElementById('mapAttrib').value  = m.attribution || '';
  document.getElementById('mapDesc').value    = m.description || '';
  document.getElementById('mapApiKey').value  = m.api_key || '';
  document.getElementById('mapOpacity').value = m.opacity ?? 1;
  document.getElementById('opacityVal').textContent = m.opacity ?? 1;
  document.getElementById('minZoom').value    = m.min_zoom ?? 0;
  document.getElementById('maxZoom').value    = m.max_zoom ?? 22;
  document.getElementById('wmsLayers').value  = m.wms_layers || '';
  document.getElementById('wmsFormat').value  = m.wms_format || 'image/png';
  switchType(m.type);
  openModal();
}

function openModal() { document.getElementById('modal').classList.add('open'); }
function closeModal() {
  document.getElementById('modal').classList.remove('open');
  clearPreview();
}
function closeModalOnBackdrop(e) { if (e.target === document.getElementById('modal')) closeModal(); }

// ─── Type Tabs ────────────────────────────────────────────────────────────────
function switchType(type) {
  currentType = type;
  document.getElementById('mapType').value = type;

  document.querySelectorAll('.tab').forEach(t => {
    t.classList.toggle('active', t.dataset.type === type);
  });

  const isWms = type === 'wms';
  document.getElementById('wmsLayersGroup').style.display = isWms ? '' : 'none';
  document.getElementById('wmsFormatGroup').style.display = isWms ? '' : 'none';

  const urlLabel = document.getElementById('urlLabel');
  const urlHint  = document.getElementById('urlHint');
  const urlInput = document.getElementById('mapUrl');

  switch (type) {
    case 'xyz':
      urlLabel.innerHTML = 'Tile URL <span class="required">*</span>';
      urlHint.textContent = 'Use {z}, {x}, {y} placeholders — e.g. https://tile.server/{z}/{x}/{y}.png';
      urlInput.placeholder = 'https://tile.server/{z}/{x}/{y}.png';
      break;
    case 'wms':
      urlLabel.innerHTML = 'WMS Endpoint URL <span class="required">*</span>';
      urlHint.textContent = 'Base URL of the WMS service (parameters added automatically)';
      urlInput.placeholder = 'https://my-geoserver.com/wms';
      break;
    case 'wmts':
      urlLabel.innerHTML = 'WMTS Tile URL <span class="required">*</span>';
      urlHint.textContent = 'WMTS tile URL template with {z}/{x}/{y} or {TileMatrix}/{TileCol}/{TileRow}';
      urlInput.placeholder = 'https://my-server.com/wmts/layer/{z}/{x}/{y}.png';
      break;
    case 'geojson':
      urlLabel.innerHTML = 'GeoJSON URL <span class="required">*</span>';
      urlHint.textContent = 'URL to a publicly accessible GeoJSON file or API endpoint';
      urlInput.placeholder = 'https://my-server.com/data/features.geojson';
      break;
  }
}

// ─── Submit Form ──────────────────────────────────────────────────────────────
async function submitMap(e) {
  e.preventDefault();
  const editId = document.getElementById('editId').value;

  const payload = {
    type:        document.getElementById('mapType').value,
    name:        document.getElementById('mapName').value.trim(),
    url:         document.getElementById('mapUrl').value.trim(),
    attribution: document.getElementById('mapAttrib').value.trim(),
    description: document.getElementById('mapDesc').value.trim(),
    api_key:     document.getElementById('mapApiKey').value.trim(),
    opacity:     parseFloat(document.getElementById('mapOpacity').value),
    min_zoom:    parseInt(document.getElementById('minZoom').value),
    max_zoom:    parseInt(document.getElementById('maxZoom').value),
    enabled:     true,
    wms_layers:  document.getElementById('wmsLayers').value.trim(),
    wms_format:  document.getElementById('wmsFormat').value,
  };

  try {
    if (editId) {
      await apiFetch(`/api/maps/${editId}`, { method: 'PUT', body: JSON.stringify(payload) });
      // Remove old layer so it gets rebuilt
      if (activeLayers[editId]) { map.removeLayer(activeLayers[editId]); delete activeLayers[editId]; }
      showToast('Map source updated', 'success');
    } else {
      await apiFetch('/api/maps', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Map source added', 'success');
    }
    closeModal();
    await loadMaps();
  } catch (err) {
    showToast('Save failed: ' + err.message, 'error');
  }
}

// ─── Preview ──────────────────────────────────────────────────────────────────
function previewLayer() {
  clearPreview();
  const status = document.getElementById('previewStatus');
  const type = document.getElementById('mapType').value;
  let url = document.getElementById('mapUrl').value.trim();
  const apiKey = document.getElementById('mapApiKey').value.trim();
  if (!url) { status.textContent = '⚠ Enter a URL first'; return; }
  if (apiKey) url = url.includes('?') ? `${url}&key=${apiKey}` : `${url}?key=${apiKey}`;

  try {
    const m = {
      type, url,
      attribution: document.getElementById('mapAttrib').value,
      min_zoom: parseInt(document.getElementById('minZoom').value) || 0,
      max_zoom: parseInt(document.getElementById('maxZoom').value) || 22,
      opacity: parseFloat(document.getElementById('mapOpacity').value) || 1,
      wms_layers: document.getElementById('wmsLayers').value,
      wms_format: document.getElementById('wmsFormat').value,
      api_key: '',   // already substituted
    };
    previewLayer = buildLeafletLayer(m);
    if (previewLayer) {
      previewLayer.addTo(map);
      status.textContent = '✓ Preview added to map';
    } else {
      status.textContent = '⚠ Could not create layer for this type';
    }
  } catch (err) {
    status.textContent = '⚠ Error: ' + err.message;
  }
}

function clearPreview() {
  if (previewLayer) { map.removeLayer(previewLayer); previewLayer = null; }
  document.getElementById('previewStatus').textContent = '';
}

// ─── Export / Import ──────────────────────────────────────────────────────────
async function exportMaps() {
  try {
    const data = await apiFetch('/api/maps');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'custom_maps.json';
    a.click();
    showToast('Maps exported', 'success');
  } catch (e) {
    showToast('Export failed: ' + e.message, 'error');
  }
}

async function importMaps(event) {
  const file = event.target.files[0];
  if (!file) return;
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const list = Array.isArray(parsed) ? parsed : [parsed];
    await apiFetch('/api/maps/import', { method: 'POST', body: JSON.stringify(list) });
    await loadMaps();
    showToast(`${list.length} map(s) imported`, 'success');
  } catch (e) {
    showToast('Import failed: ' + e.message, 'error');
  }
  event.target.value = '';
}

// ─── Toast ────────────────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg, type = '') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast ${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}

// ─── Escape HTML ──────────────────────────────────────────────────────────────
function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

// ─── Bootstrap ────────────────────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', loadMaps);
