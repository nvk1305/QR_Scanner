import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  get,
  getDatabase,
  onValue,
  ref,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { TILE_COUNT, TILE_NAMES } from './tiles-config.js';

const COLLECTION_NAME = 'qr_scans';
const TOP_USER_LIMIT = 15;

const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const tabUsersBtn = document.getElementById('tab-users');
const tabStallsBtn = document.getElementById('tab-stalls');
const usersPanel = document.getElementById('users-panel');
const stallsPanel = document.getElementById('stalls-panel');

const refreshModeSelect = document.getElementById('refresh-mode');
const refreshNowBtn = document.getElementById('refresh-now-btn');
const copyLinkBtn = document.getElementById('copy-link-btn');
const lastUpdatedEl = document.getElementById('last-updated');

const kpi1Label = document.getElementById('kpi-1-label');
const kpi1Value = document.getElementById('kpi-1-value');
const kpi2Label = document.getElementById('kpi-2-label');
const kpi2Value = document.getElementById('kpi-2-value');
const kpi3Label = document.getElementById('kpi-3-label');
const kpi3Value = document.getElementById('kpi-3-value');

const userLeaderboardList = document.getElementById('user-leaderboard-list');
const leaderboardList = document.getElementById('leaderboard-list');
const toastContainer = document.getElementById('toast-container');

let db = null;
let unsubscribeLive = null;
let pollTimer = null;
let latestRecords = [];
let activeView = new URLSearchParams(window.location.search).get('view') === 'stalls' ? 'stalls' : 'users';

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

function getScanTimeMs(record, preferFirst = false) {
  if (preferFirst) {
    if (typeof record.firstScannedAt === 'number') return record.firstScannedAt;
    if (record.firstScannedClientIso) {
      const ms = new Date(record.firstScannedClientIso).getTime();
      if (!Number.isNaN(ms)) return ms;
    }
  }
  if (typeof record.lastScannedAt === 'number') return record.lastScannedAt;
  if (record.lastScannedClientIso) {
    const ms = new Date(record.lastScannedClientIso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

function formatTime(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleTimeString(undefined, {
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

function computeUserLeaderboard(records) {
  const userMap = new Map();

  for (const record of records) {
    const qr = record.qrNumber ? String(record.qrNumber).trim() : '';
    const tileId = Number(record.tileId);
    if (!qr || tileId < 1 || tileId > TILE_COUNT) continue;

    const ts = getScanTimeMs(record, true);
    const entry = userMap.get(qr) || {
      qrNumber: qr,
      visitedStalls: new Set(),
      firstScanMs: Infinity,
      lastScanMs: 0,
    };

    entry.visitedStalls.add(tileId);
    if (ts > 0) {
      entry.firstScanMs = Math.min(entry.firstScanMs, ts);
      entry.lastScanMs = Math.max(entry.lastScanMs, ts);
    }
    userMap.set(qr, entry);
  }

  const allUsers = Array.from(userMap.values())
    .map((u) => {
      const hasTimes = Number.isFinite(u.firstScanMs) && u.lastScanMs > 0;
      const totalTimeMs = hasTimes ? Math.max(0, u.lastScanMs - u.firstScanMs) : 0;
      return {
        qrNumber: u.qrNumber,
        stallsVisited: u.visitedStalls.size,
        firstScanMs: hasTimes ? u.firstScanMs : 0,
        lastScanMs: hasTimes ? u.lastScanMs : 0,
        totalTimeMs,
      };
    })
    .sort((a, b) => {
      if (b.stallsVisited !== a.stallsVisited) return b.stallsVisited - a.stallsVisited;
      if (a.totalTimeMs !== b.totalTimeMs) return a.totalTimeMs - b.totalTimeMs;
      return a.lastScanMs - b.lastScanMs;
    });

  const finishers = allUsers.filter((u) => u.stallsVisited === TILE_COUNT);

  return {
    topUsers: allUsers.slice(0, TOP_USER_LIMIT),
    completedCount: finishers.length,
    totalUsers: allUsers.length,
    fastestTime: finishers[0]
      ? formatDuration(finishers[0].totalTimeMs)
      : (allUsers[0] ? `${allUsers[0].stallsVisited}/${TILE_COUNT} (${formatDuration(allUsers[0].totalTimeMs)})` : '—'),
  };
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

    const ts = getScanTimeMs(record, false);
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

function renderUserLeaderboard(userStats) {
  userLeaderboardList.innerHTML = '';

  if (userStats.topUsers.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'lb-empty';
    empty.textContent = 'No user scans recorded yet.';
    userLeaderboardList.appendChild(empty);
    return;
  }

  userStats.topUsers.forEach((user, index) => {
    const rank = index + 1;
    const pct = Math.round((user.stallsVisited / TILE_COUNT) * 100);

    const row = document.createElement('div');
    row.className = `lb-row${rank <= 3 ? ` rank-${rank}` : ''}`;
    row.setAttribute('role', 'listitem');

    const rankEl = document.createElement('div');
    rankEl.className = 'lb-rank';
    rankEl.textContent = `#${rank}`;

    const mainEl = document.createElement('div');
    mainEl.className = 'lb-main';

    const headerEl = document.createElement('div');
    headerEl.className = 'lb-row-top';

    const nameEl = document.createElement('div');
    nameEl.className = 'lb-name mono';
    nameEl.textContent = `QR: ${user.qrNumber}`;

    const scoreEl = document.createElement('div');
    scoreEl.className = 'lb-count';
    scoreEl.textContent = `${user.stallsVisited}/${TILE_COUNT} · ${formatDuration(user.totalTimeMs)}`;

    headerEl.append(nameEl, scoreEl);

    const barTrack = document.createElement('div');
    barTrack.className = 'lb-bar-track';

    const barFill = document.createElement('div');
    barFill.className = 'lb-bar-fill';
    barFill.style.width = `${pct}%`;
    barTrack.appendChild(barFill);

    const metaEl = document.createElement('div');
    metaEl.className = 'lb-meta';
    metaEl.textContent = user.stallsVisited > 1
      ? `Elapsed: ${formatDuration(user.totalTimeMs)} · ${formatTime(user.firstScanMs)} → ${formatTime(user.lastScanMs)}`
      : `Started: ${formatTime(user.firstScanMs)}`;

    mainEl.append(headerEl, barTrack, metaEl);
    row.append(rankEl, mainEl);
    userLeaderboardList.appendChild(row);
  });
}

function renderStallLeaderboard(stallStats) {
  leaderboardList.innerHTML = '';

  stallStats.ranked.forEach((stall, index) => {
    const rank = index + 1;
    const pct = stallStats.maxCount > 0 ? Math.round((stall.count / stallStats.maxCount) * 100) : 0;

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
    metaEl.textContent = stall.lastScanMs ? `Last: ${formatTime(stall.lastScanMs)}` : 'No scans yet';

    mainEl.append(headerEl, barTrack, metaEl);
    row.append(rankEl, mainEl);
    leaderboardList.appendChild(row);
  });
}

function renderActiveView(records) {
  latestRecords = records;
  const userStats = computeUserLeaderboard(records);
  const stallStats = computeStallStats(records);

  lastUpdatedEl.textContent = `Updated: ${new Date().toLocaleTimeString()}`;

  if (activeView === 'users') {
    kpi1Label.textContent = `Completed (${TILE_COUNT}/${TILE_COUNT} Stalls)`;
    kpi1Value.textContent = String(userStats.completedCount);
    kpi2Label.textContent = 'Total Visitors';
    kpi2Value.textContent = String(userStats.totalUsers);
    kpi3Label.textContent = userStats.completedCount > 0 ? 'Fastest Time (17/17)' : 'Current Leader';
    kpi3Value.textContent = userStats.fastestTime;
  } else {
    kpi1Label.textContent = 'Total Stall Scans';
    kpi1Value.textContent = String(stallStats.totalScans);
    kpi2Label.textContent = 'Unique Visitors';
    kpi2Value.textContent = String(stallStats.uniqueVisitors);
    kpi3Label.textContent = 'Leading Stall';
    kpi3Value.textContent = stallStats.topStall;
  }

  renderUserLeaderboard(userStats);
  renderStallLeaderboard(stallStats);
}

function setActiveView(view) {
  activeView = view;
  const isUsers = view === 'users';

  tabUsersBtn.classList.toggle('active', isUsers);
  tabUsersBtn.setAttribute('aria-selected', String(isUsers));
  tabStallsBtn.classList.toggle('active', !isUsers);
  tabStallsBtn.setAttribute('aria-selected', String(!isUsers));

  usersPanel.classList.toggle('hidden', !isUsers);
  stallsPanel.classList.toggle('hidden', isUsers);

  const url = new URL(window.location.href);
  url.searchParams.set('view', view);
  window.history.replaceState({}, '', url);

  renderActiveView(latestRecords);
}

async function fetchOnce() {
  if (!db) return;
  try {
    const snapshot = await get(ref(db, COLLECTION_NAME));
    const val = snapshot.val() || {};
    renderActiveView(Object.values(val));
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
        renderActiveView(Object.values(val));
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
  setActiveView(activeView);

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

tabUsersBtn.addEventListener('click', () => setActiveView('users'));
tabStallsBtn.addEventListener('click', () => setActiveView('stalls'));
refreshModeSelect.addEventListener('change', applyRefreshMode);
refreshNowBtn.addEventListener('click', fetchOnce);
copyLinkBtn.addEventListener('click', copyShareLink);

init();
