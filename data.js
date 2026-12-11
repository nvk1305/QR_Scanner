import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getDatabase,
  onValue,
  ref,
  update,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { TILE_COUNT, TILE_NAMES } from './tiles-config.js';

const COLLECTION_NAME = 'qr_scans';

const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const rowCountEl = document.getElementById('row-count');
const exportCsvBtn = document.getElementById('export-csv-btn');
const recordsThead = document.getElementById('records-thead');
const recordsTbody = document.getElementById('records-tbody');
const toastContainer = document.getElementById('toast-container');

let db = null;
let userRows = [];

function getTimeMs(record) {
  if (typeof record.firstScannedAt === 'number') return record.firstScannedAt;
  if (record.firstScannedClientIso) {
    const ms = new Date(record.firstScannedClientIso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  if (typeof record.lastScannedAt === 'number') return record.lastScannedAt;
  if (record.lastScannedClientIso) {
    const ms = new Date(record.lastScannedClientIso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

function formatTimestamp(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function formatDuration(ms) {
  const totalSeconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${seconds}s`;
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

function buildTableHeader() {
  recordsThead.innerHTML = '';
  const tr = document.createElement('tr');

  const baseHeaders = ['QR Number', 'Stalls Visited', 'Total Time'];
  for (const label of baseHeaders) {
    const th = document.createElement('th');
    th.textContent = label;
    if (label === 'QR Number') th.className = 'sticky-col';
    tr.appendChild(th);
  }

  for (const stallName of TILE_NAMES) {
    const th = document.createElement('th');
    th.textContent = stallName;
    tr.appendChild(th);
  }

  const actionTh = document.createElement('th');
  actionTh.textContent = 'Action';
  tr.appendChild(actionTh);

  recordsThead.appendChild(tr);
}

function pivotRecordsByUser(entries) {
  const userMap = new Map();

  for (const [firebaseKey, record] of entries) {
    if (!record) continue;
    const qr = record.qrNumber ? String(record.qrNumber).trim() : '';
    const tileId = Number(record.tileId);
    if (!qr) continue;

    const entry = userMap.get(qr) || {
      qrNumber: qr,
      keys: [],
      stallTimestamps: new Map(),
      firstScanMs: Infinity,
      lastScanMs: 0,
    };

    entry.keys.push(firebaseKey);

    if (tileId >= 1 && tileId <= TILE_COUNT) {
      const ts = getTimeMs(record);
      const existingTs = entry.stallTimestamps.get(tileId);
      if (!existingTs || (ts > 0 && ts < existingTs)) {
        entry.stallTimestamps.set(tileId, ts);
      }
      if (ts > 0) {
        entry.firstScanMs = Math.min(entry.firstScanMs, ts);
        entry.lastScanMs = Math.max(entry.lastScanMs, ts);
      }
    }

    userMap.set(qr, entry);
  }

  return Array.from(userMap.values()).map((u) => {
    const hasTimes = Number.isFinite(u.firstScanMs) && u.lastScanMs > 0;
    const totalTimeMs = hasTimes ? Math.max(0, u.lastScanMs - u.firstScanMs) : 0;
    return {
      qrNumber: u.qrNumber,
      keys: u.keys,
      stallsVisited: u.stallTimestamps.size,
      stallTimestamps: u.stallTimestamps,
      firstScanMs: hasTimes ? u.firstScanMs : 0,
      lastScanMs: hasTimes ? u.lastScanMs : 0,
      totalTimeMs,
    };
  });
}

function getFilteredAndSortedUsers() {
  const query = searchInput.value.trim().toLowerCase();
  const sortMode = sortSelect.value;

  const filtered = userRows.filter((row) => {
    if (!query) return true;
    return row.qrNumber.toLowerCase().includes(query);
  });

  filtered.sort((a, b) => {
    switch (sortMode) {
      case 'stalls_desc':
        if (b.stallsVisited !== a.stallsVisited) return b.stallsVisited - a.stallsVisited;
        return a.totalTimeMs - b.totalTimeMs;
      case 'time_asc':
        if (b.stallsVisited !== a.stallsVisited) return b.stallsVisited - a.stallsVisited;
        return a.totalTimeMs - b.totalTimeMs;
      case 'qr_asc':
        return a.qrNumber.localeCompare(b.qrNumber, undefined, { numeric: true });
      case 'last_desc':
      default:
        return b.lastScanMs - a.lastScanMs;
    }
  });

  return filtered;
}

async function deleteUserRow(userRow) {
  if (!db || !userRow.keys.length) return;
  const confirmed = window.confirm(
    `Delete all ${userRow.stallsVisited} stall scan(s) for QR "${userRow.qrNumber}"?`,
  );
  if (!confirmed) return;

  try {
    const updates = {};
    for (const key of userRow.keys) {
      updates[key] = null;
    }
    await update(ref(db, COLLECTION_NAME), updates);
    showToast(`Deleted row for QR "${userRow.qrNumber}"`, 'created');
  } catch (err) {
    showToast(err?.message || 'Failed to delete row', 'error');
  }
}

function renderTable() {
  const rows = getFilteredAndSortedUsers();
  const totalCols = 3 + TILE_COUNT + 1;
  rowCountEl.textContent = `${rows.length} ${rows.length === 1 ? 'user' : 'users'}`;
  recordsTbody.innerHTML = '';

  if (rows.length === 0) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = totalCols;
    td.className = 'empty-state';
    td.textContent = userRows.length === 0
      ? 'No user scans recorded yet.'
      : 'No users match your search.';
    tr.appendChild(td);
    recordsTbody.appendChild(tr);
    return;
  }

  for (const row of rows) {
    const tr = document.createElement('tr');

    const qrTd = document.createElement('td');
    qrTd.className = 'mono sticky-col';
    qrTd.textContent = row.qrNumber;
    tr.appendChild(qrTd);

    const visitedTd = document.createElement('td');
    const visitedBadge = document.createElement('span');
    visitedBadge.className = 'tile-badge';
    visitedBadge.textContent = `${row.stallsVisited} / ${TILE_COUNT}`;
    visitedTd.appendChild(visitedBadge);
    tr.appendChild(visitedTd);

    const timeTd = document.createElement('td');
    timeTd.className = 'mono';
    timeTd.textContent = row.stallsVisited > 1 ? formatDuration(row.totalTimeMs) : '—';
    tr.appendChild(timeTd);

    for (let tileId = 1; tileId <= TILE_COUNT; tileId += 1) {
      const td = document.createElement('td');
      const ts = row.stallTimestamps.get(tileId);
      td.className = ts ? 'cell-ts' : 'muted-cell';
      td.textContent = ts ? formatTimestamp(ts) : '—';
      tr.appendChild(td);
    }

    const actionTd = document.createElement('td');
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-danger btn-sm';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', () => deleteUserRow(row));
    actionTd.appendChild(delBtn);
    tr.appendChild(actionTd);

    recordsTbody.appendChild(tr);
  }
}

function exportCsv() {
  const rows = getFilteredAndSortedUsers();
  if (rows.length === 0) {
    showToast('No user rows to export', 'error');
    return;
  }

  const headers = ['qrNumber', 'stallsVisited', 'totalTime', ...TILE_NAMES];
  const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

  const lines = [
    headers.map(escapeCsv).join(','),
    ...rows.map((row) => {
      const stallCells = TILE_NAMES.map((_, idx) => {
        const ts = row.stallTimestamps.get(idx + 1);
        return ts ? new Date(ts).toISOString() : '';
      });
      return [
        row.qrNumber,
        `${row.stallsVisited}/${TILE_COUNT}`,
        row.stallsVisited > 1 ? formatDuration(row.totalTimeMs) : '0s',
        ...stallCells,
      ].map(escapeCsv).join(',');
    }),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `insyte2026-user-stall-data-${new Date().toISOString().slice(0, 10)}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

function init() {
  buildTableHeader();

  if (!isFirebaseConfigured(firebaseConfig)) {
    setConnectionStatus('demo', 'Not Configured');
    recordsTbody.innerHTML = `<tr><td colspan="${3 + TILE_COUNT + 1}" class="empty-state">Firebase is not configured.</td></tr>`;
    return;
  }

  try {
    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    setConnectionStatus('connected', 'Firebase Live');

    onValue(
      ref(db, COLLECTION_NAME),
      (snapshot) => {
        const val = snapshot.val() || {};
        userRows = pivotRecordsByUser(Object.entries(val));
        renderTable();
      },
      (err) => {
        setConnectionStatus('error', 'Firebase Error');
        recordsTbody.innerHTML = `<tr><td colspan="${3 + TILE_COUNT + 1}" class="empty-state">${err?.message || 'Permission denied reading /qr_scans'}</td></tr>`;
        showToast(err?.message || 'Failed to read /qr_scans', 'error');
      },
    );
  } catch (err) {
    setConnectionStatus('error', 'Firebase Error');
    showToast(err?.message || 'Firebase initialization failed', 'error');
  }
}

searchInput.addEventListener('input', renderTable);
sortSelect.addEventListener('change', renderTable);
exportCsvBtn.addEventListener('click', exportCsv);

init();
