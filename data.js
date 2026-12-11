import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getDatabase,
  onValue,
  ref,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { TILE_COUNT, getTileName } from './tiles-config.js';

const COLLECTION_NAME = 'qr_scans';

const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const searchInput = document.getElementById('search-input');
const tileFilter = document.getElementById('tile-filter');
const sortSelect = document.getElementById('sort-select');
const rowCountEl = document.getElementById('row-count');
const exportCsvBtn = document.getElementById('export-csv-btn');
const recordsTbody = document.getElementById('records-tbody');
const toastContainer = document.getElementById('toast-container');

let allRecords = [];

function formatTileLabel(tileId, tileName) {
  if (tileName) return tileName;
  const num = Number(tileId);
  if (!Number.isFinite(num)) return '—';
  return getTileName(num);
}

function getTimeMs(value, fallbackIso) {
  if (typeof value === 'number') return value;
  if (fallbackIso) {
    const ms = new Date(fallbackIso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

function formatTimestamp(value, fallbackIso) {
  const ms = getTimeMs(value, fallbackIso);
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getIsoTimestamp(record) {
  if (record.lastScannedClientIso) return record.lastScannedClientIso;
  const ms = getTimeMs(record.lastScannedAt);
  return ms ? new Date(ms).toISOString() : '—';
}

function setConnectionStatus(status, label) {
  connectionPill.className = `connection-pill ${status}`;
  connectionText.textContent = label;
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 4000);
}

function populateTileFilter() {
  for (let i = 1; i <= TILE_COUNT; i += 1) {
    const option = document.createElement('option');
    option.value = String(i);
    option.textContent = formatTileLabel(i);
    tileFilter.appendChild(option);
  }
}

function getFilteredAndSortedRecords() {
  const query = searchInput.value.trim().toLowerCase();
  const selectedTile = tileFilter.value;
  const sortMode = sortSelect.value;

  const filtered = allRecords.filter((record) => {
    if (selectedTile !== 'all' && String(record.tileId) !== selectedTile) {
      return false;
    }
    if (query) {
      const qr = String(record.qrNumber || '').toLowerCase();
      const tile = formatTileLabel(record.tileId).toLowerCase();
      return qr.includes(query) || tile.includes(query);
    }
    return true;
  });

  filtered.sort((a, b) => {
    switch (sortMode) {
      case 'first_desc':
        return getTimeMs(b.firstScannedAt, b.firstScannedClientIso) - getTimeMs(a.firstScannedAt, a.firstScannedClientIso);
      case 'tile_asc':
        return Number(a.tileId || 0) - Number(b.tileId || 0);
      case 'qr_asc':
        return String(a.qrNumber || '').localeCompare(String(b.qrNumber || ''));
      case 'scans_desc':
        return Number(b.scanCount || 0) - Number(a.scanCount || 0);
      case 'last_desc':
      default:
        return getTimeMs(b.lastScannedAt, b.lastScannedClientIso) - getTimeMs(a.lastScannedAt, a.lastScannedClientIso);
    }
  });

  return filtered;
}

function renderTable() {
  const rows = getFilteredAndSortedRecords();
  rowCountEl.textContent = `${rows.length} ${rows.length === 1 ? 'row' : 'rows'}`;
  recordsTbody.innerHTML = '';

  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 6;
    td.className = 'empty-state';
    td.textContent = allRecords.length === 0
      ? 'No QR scans recorded yet.'
      : 'No records match your current filter.';
    tr.appendChild(td);
    recordsTbody.appendChild(tr);
    return;
  }

  for (const record of rows) {
    const tr = document.createElement('tr');

    const tileTd = document.createElement('td');
    const tileBadge = document.createElement('span');
    tileBadge.className = 'tile-badge';
    tileBadge.textContent = formatTileLabel(record.tileId, record.tileName);
    tileTd.appendChild(tileBadge);

    const qrTd = document.createElement('td');
    qrTd.className = 'mono';
    qrTd.textContent = record.qrNumber || '—';

    const countTd = document.createElement('td');
    countTd.textContent = String(record.scanCount ?? 1);

    const firstTd = document.createElement('td');
    firstTd.textContent = formatTimestamp(record.firstScannedAt, record.firstScannedClientIso);

    const lastTd = document.createElement('td');
    lastTd.textContent = formatTimestamp(record.lastScannedAt, record.lastScannedClientIso);

    const isoTd = document.createElement('td');
    isoTd.className = 'mono muted-cell';
    isoTd.textContent = getIsoTimestamp(record);

    tr.append(tileTd, qrTd, countTd, firstTd, lastTd, isoTd);
    recordsTbody.appendChild(tr);
  }
}

function exportCsv() {
  const rows = getFilteredAndSortedRecords();
  if (rows.length === 0) {
    showToast('No records to export', 'error');
    return;
  }

  const headers = [
    'tileId',
    'tileLabel',
    'qrNumber',
    'scanCount',
    'firstScannedAt',
    'lastScannedAt',
    'timestampIso',
  ];

  const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const lines = [
    headers.join(','),
    ...rows.map((r) => [
      r.tileId,
      formatTileLabel(r.tileId, r.tileName),
      r.qrNumber,
      r.scanCount ?? 1,
      formatTimestamp(r.firstScannedAt, r.firstScannedClientIso),
      formatTimestamp(r.lastScannedAt, r.lastScannedClientIso),
      getIsoTimestamp(r),
    ].map(escapeCsv).join(',')),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `qr-tile-data-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function init() {
  populateTileFilter();

  if (!isFirebaseConfigured(firebaseConfig)) {
    setConnectionStatus('demo', 'Not Configured');
    recordsTbody.innerHTML = '<tr><td colspan="6" class="empty-state">Firebase is not configured.</td></tr>';
    return;
  }

  try {
    const app = initializeApp(firebaseConfig);
    const db = getDatabase(app);
    setConnectionStatus('connected', 'Firebase Live');

    onValue(
      ref(db, COLLECTION_NAME),
      (snapshot) => {
        const val = snapshot.val() || {};
        allRecords = Object.values(val);
        renderTable();
      },
      (err) => {
        setConnectionStatus('error', 'Firebase Error');
        recordsTbody.innerHTML = `<tr><td colspan="6" class="empty-state">${err?.message || 'Permission denied reading /qr_scans'}</td></tr>`;
        showToast(err?.message || 'Failed to read /qr_scans', 'error');
      },
    );
  } catch (err) {
    setConnectionStatus('error', 'Firebase Error');
    showToast(err?.message || 'Firebase initialization failed', 'error');
  }
}

searchInput.addEventListener('input', renderTable);
tileFilter.addEventListener('change', renderTable);
sortSelect.addEventListener('change', renderTable);
exportCsvBtn.addEventListener('click', exportCsv);

init();
