import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  get,
  getDatabase,
  onValue,
  ref,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { TILE_NAMES } from './tiles-config.js';

const COLLECTION_NAME = 'qr_scans';

const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const refreshModeSelect = document.getElementById('refresh-mode');
const refreshNowBtn = document.getElementById('refresh-now-btn');
const copyLinkBtn = document.getElementById('copy-link-btn');
const lastUpdatedEl = document.getElementById('last-updated');

const kpiTotalScans = document.getElementById('kpi-total-scans');
const kpiUniqueVisitors = document.getElementById('kpi-unique-visitors');
const kpiTopStall = document.getElementById('kpi-top-stall');
const leaderboardList = document.getElementById('leaderboard-list');
const toastContainer = document.getElementById('toast-container');

let db = null;
let unsubscribeLive = null;
let pollTimer = null;
let latestRecords = [];

function setConnectionStatus(status, label) {
  connectionPill.className = `connection-pill ${status}`;
  connectionText.textContent = label;
}

function showToast(message, type = 'info') {
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  toastContainer.appendChild(toast);
  setTimeout(() => toast.remove(), 3500);
}

function getTimeMs(record) {
  if (typeof record.lastScannedAt === 'number') return record.lastScannedAt;
  if (record.lastScannedClientIso) {
    const ms = new Date(record.lastScannedClientIso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

function formatTime(ms) {
  if (!ms) return 'No scans yet';
  return `Last: ${new Date(ms).toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })}`;
}

function computeStallStats(records) {
  const stallMap = new Map();
  TILE_NAMES.forEach((name, idx) => {
    stallMap.set(idx + 1, {
      tileId: idx + 1,
      name,
      uniqueQrs: new Set(),
      lastScanMs: 0,
    });
  });

  const allUniqueQrs = new Set();

  for (const record of records) {
    const tileId = Number(record.tileId);
    const qr = record.qrNumber ? String(record.qrNumber).trim() : '';
    const stall = stallMap.get(tileId);
    if (!stall || !qr) continue;

    stall.uniqueQrs.add(qr);
    allUniqueQrs.add(qr);

    const ts = getTimeMs(record);
    if (ts > stall.lastScanMs) {
      stall.lastScanMs = ts;
    }
  }

  const ranked = Array.from(stallMap.values())
    .map((s) => ({
      tileId: s.tileId,
      name: s.name,
      count: s.uniqueQrs.size,
      lastScanMs: s.lastScanMs,
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.tileId - b.tileId;
    });

  const totalScans = ranked.reduce((sum, s) => sum + s.count, 0);
  const topStall = ranked[0] && ranked[0].count > 0 ? `${ranked[0].name} (${ranked[0].count})` : '—';

  return {
    ranked,
    totalScans,
    uniqueVisitors: allUniqueQrs.size,
    topStall,
    maxCount: ranked[0] ? ranked[0].count : 0,
  };
}

function renderLeaderboard(records) {
  latestRecords = records;
  const { ranked, totalScans, uniqueVisitors, topStall, maxCount } = computeStallStats(records);

  kpiTotalScans.textContent = String(totalScans);
  kpiUniqueVisitors.textContent = String(uniqueVisitors);
  kpiTopStall.textContent = topStall;
  lastUpdatedEl.textContent = `Updated: ${new Date().toLocaleTimeString()}`;

  leaderboardList.innerHTML = '';

  ranked.forEach((stall, index) => {
    const rank = index + 1;
    const pct = maxCount > 0 ? Math.round((stall.count / maxCount) * 100) : 0;

    const row = document.createElement('div');
    row.className = `lb-row${rank <= 3 && stall.count > 0 ? ` rank-${rank}` : ''}`;
    row.setAttribute('role', 'listitem');

    const rankEl = document.createElement('div');
    rankEl.className = 'lb-rank';
    rankEl.textContent = `#${rank}`;

    const mainEl = document.createElement('div');
    mainEl.className = 'lb-main';

    const headerEl = document.createElement('div');
    headerEl.className = 'lb-row-top';

    const nameEl = document.createElement('div');
    nameEl.className = 'lb-name';
    nameEl.textContent = stall.name;

    const countEl = document.createElement('div');
    countEl.className = 'lb-count';
    countEl.textContent = String(stall.count);

    headerEl.append(nameEl, countEl);

    const barTrack = document.createElement('div');
    barTrack.className = 'lb-bar-track';

    const barFill = document.createElement('div');
    barFill.className = 'lb-bar-fill';
    barFill.style.width = `${pct}%`;
    barTrack.appendChild(barFill);

    const metaEl = document.createElement('div');
    metaEl.className = 'lb-meta';
    metaEl.textContent = formatTime(stall.lastScanMs);

    mainEl.append(headerEl, barTrack, metaEl);
    row.append(rankEl, mainEl);
    leaderboardList.appendChild(row);
  });
}

async function fetchOnce() {
  if (!db) return;
  try {
    const snapshot = await get(ref(db, COLLECTION_NAME));
    const val = snapshot.val() || {};
    renderLeaderboard(Object.values(val));
  } catch (err) {
    setConnectionStatus('error', 'Firebase Error');
    showToast(err?.message || 'Failed to refresh leaderboard', 'error');
  }
}

function clearSubscriptions() {
  if (unsubscribeLive) {
    unsubscribeLive();
    unsubscribeLive = null;
  }
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
}

function applyRefreshMode() {
  clearSubscriptions();
  if (!db) return;

  const mode = refreshModeSelect.value;

  if (mode === 'live') {
    setConnectionStatus('connected', 'Firebase Live');
    unsubscribeLive = onValue(
      ref(db, COLLECTION_NAME),
      (snapshot) => {
        const val = snapshot.val() || {};
        renderLeaderboard(Object.values(val));
      },
      (err) => {
        setConnectionStatus('error', 'Firebase Error');
        showToast(err?.message || 'Firebase sync error', 'error');
      },
    );
    return;
  }

  setConnectionStatus('connected', mode === 'manual' ? 'Manual Refresh' : `Auto (${Number(mode) / 1000}s)`);
  fetchOnce();

  if (mode !== 'manual') {
    pollTimer = setInterval(fetchOnce, Number(mode));
  }
}

async function copyShareLink() {
  const url = window.location.href;
  try {
    await navigator.clipboard.writeText(url);
    showToast('Leaderboard link copied to clipboard', 'created');
  } catch {
    showToast(url, 'info');
  }
}

function init() {
  renderLeaderboard([]);

  if (!isFirebaseConfigured(firebaseConfig)) {
    setConnectionStatus('demo', 'Not Configured');
    return;
  }

  try {
    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    applyRefreshMode();
  } catch (err) {
    setConnectionStatus('error', 'Firebase Error');
    showToast(err?.message || 'Firebase initialization failed', 'error');
  }
}

refreshModeSelect.addEventListener('change', applyRefreshMode);
refreshNowBtn.addEventListener('click', fetchOnce);
copyLinkBtn.addEventListener('click', copyShareLink);

init();
