import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getDatabase,
  onValue,
  ref,
  runTransaction,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig, isFirebaseConfigured } from './firebase-config.js';
import { TILE_COUNT, getTileName } from './tiles-config.js';

const COLLECTION_NAME = 'qr_scans';

const tilesGrid = document.getElementById('tiles-grid');
const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const setupBanner = document.getElementById('setup-banner');

const scannerModal = document.getElementById('scanner-modal');
const modalTileBadge = document.getElementById('modal-tile-badge');
const closeModalBtn = document.getElementById('close-modal-btn');
const startCameraBtn = document.getElementById('start-camera-btn');
const stopCameraBtn = document.getElementById('stop-camera-btn');
const cameraStatus = document.getElementById('camera-status');
const manualScanForm = document.getElementById('manual-scan-form');
const qrInput = document.getElementById('qr-input');
const submitScanBtn = document.getElementById('submit-scan-btn');
const toastContainer = document.getElementById('toast-container');

let db = null;
let useFirebase = false;
let activeTileId = null;
let html5QrCode = null;
let isScanningCamera = false;
let isSubmittingScan = false;
let lastFlashedTile = null;

// Map of tileId (1..TILE_COUNT) -> { lastScan, uniqueQrs: Set<string> }
let tileScans = new Map();
// Local demo store when Firebase is not yet configured (keyed by tileId__qrNumber)
const demoRecords = new Map();

function formatTileLabel(tileId) {
  return getTileName(tileId);
}

function toDbKey(qrNumber) {
  return encodeURIComponent(qrNumber).replace(/[.#$[\]]/g, (ch) =>
    `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function formatTimestamp(value) {
  if (!value) return '—';
  const date = typeof value === 'number' ? new Date(value) : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function getTimestampMs(record) {
  if (typeof record.lastScannedAt === 'number') return record.lastScannedAt;
  if (record.lastScannedClientIso) return new Date(record.lastScannedClientIso).getTime();
  return 0;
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
  setTimeout(() => toast.remove(), 3800);
}

function rebuildTileMap(records) {
  const nextMap = new Map();
  for (const record of records) {
    const tileId = Number(record.tileId);
    if (tileId < 1 || tileId > TILE_COUNT) continue;
    const entry = nextMap.get(tileId) || { lastScan: null, uniqueQrs: new Set() };
    if (record.qrNumber) {
      entry.uniqueQrs.add(String(record.qrNumber));
    }
    if (!entry.lastScan || getTimestampMs(record) >= getTimestampMs(entry.lastScan)) {
      entry.lastScan = record;
    }
    nextMap.set(tileId, entry);
  }
  tileScans = nextMap;
  renderTiles();
}

function renderTiles() {
  tilesGrid.innerHTML = '';

  for (let tileId = 1; tileId <= TILE_COUNT; tileId += 1) {
    const tileEntry = tileScans.get(tileId) || null;
    const lastScan = tileEntry ? tileEntry.lastScan : null;
    const uniqueCount = tileEntry ? tileEntry.uniqueQrs.size : 0;
    const hasData = Boolean(lastScan);

    const card = document.createElement('div');
    card.className = `tile-card${hasData ? ' active' : ''}`;
    card.setAttribute('role', 'listitem');
    card.dataset.tileId = String(tileId);

    if (lastFlashedTile && lastFlashedTile.tileId === tileId) {
      card.classList.add(lastFlashedTile.action === 'created' ? 'flash-created' : 'flash-updated');
    }

    const top = document.createElement('div');
    top.className = 'tile-top';

    const badge = document.createElement('span');
    badge.className = 'tile-badge';
    badge.textContent = formatTileLabel(tileId);

    const status = document.createElement('span');
    status.className = `status-dot${hasData ? ' has-data' : ''}`;
    status.textContent = hasData ? 'Active' : 'Idle';

    top.append(badge, status);

    const body = document.createElement('div');
    body.className = 'tile-body';

    const qrEl = document.createElement('div');
    qrEl.className = `tile-qr${hasData ? '' : ' empty'}`;
    qrEl.textContent = hasData ? lastScan.qrNumber : 'Tap to scan';

    const timeEl = document.createElement('div');
    timeEl.className = 'tile-time';
    timeEl.textContent = hasData
      ? formatTimestamp(lastScan.lastScannedAt || lastScan.lastScannedClientIso)
      : 'No scans yet';

    const countEl = document.createElement('div');
    countEl.className = 'scan-count-chip';
    countEl.textContent = hasData ? `Scanned: ${uniqueCount}` : 'Ready';

    body.append(qrEl, timeEl, countEl);

    const footer = document.createElement('div');
    footer.className = 'tile-footer';

    const scanBtn = document.createElement('button');
    scanBtn.type = 'button';
    scanBtn.className = 'btn btn-primary btn-scan-big';
    scanBtn.textContent = 'Scan QR';
    scanBtn.addEventListener('click', (event) => {
      event.stopPropagation();
      openScannerModal(tileId);
    });

    footer.append(scanBtn);
    card.append(top, body, footer);
    card.addEventListener('click', () => openScannerModal(tileId));
    tilesGrid.appendChild(card);
  }
}

async function upsertInFirebase(tileId, qrNumber) {
  const scanKey = `${tileId}__${toDbKey(qrNumber)}`;
  const scanRef = ref(db, `${COLLECTION_NAME}/${scanKey}`);
  const nowIso = new Date().toISOString();
  let action = 'created';

  await runTransaction(scanRef, (current) => {
    if (current) {
      action = 'duplicate';
      return {
        ...current,
        tileId,
        tileName: getTileName(tileId),
        lastScannedAt: serverTimestamp(),
        lastScannedClientIso: nowIso,
        scanCount: 1,
      };
    }

    action = 'created';
    return {
      qrNumber,
      tileId,
      tileName: getTileName(tileId),
      firstScannedAt: serverTimestamp(),
      firstScannedClientIso: nowIso,
      lastScannedAt: serverTimestamp(),
      lastScannedClientIso: nowIso,
      scanCount: 1,
    };
  });

  return { action };
}

function upsertInDemoStore(tileId, qrNumber) {
  const nowIso = new Date().toISOString();
  const scanKey = `${tileId}__${qrNumber}`;
  const existing = demoRecords.get(scanKey);

  if (existing) {
    const updated = {
      ...existing,
      tileId,
      tileName: getTileName(tileId),
      lastScannedClientIso: nowIso,
      scanCount: 1,
    };
    demoRecords.set(scanKey, updated);
    rebuildTileMap(Array.from(demoRecords.values()));
    return { action: 'duplicate' };
  }

  const created = {
    qrNumber,
    tileId,
    tileName: getTileName(tileId),
    firstScannedClientIso: nowIso,
    lastScannedClientIso: nowIso,
    scanCount: 1,
  };
  demoRecords.set(scanKey, created);
  rebuildTileMap(Array.from(demoRecords.values()));
  return { action: 'created' };
}

async function submitScan(tileId, rawQrNumber) {
  const qrNumber = rawQrNumber.trim();
  if (!qrNumber || isSubmittingScan) return;

  isSubmittingScan = true;
  submitScanBtn.disabled = true;

  try {
    const result = useFirebase
      ? await upsertInFirebase(tileId, qrNumber)
      : upsertInDemoStore(tileId, qrNumber);

    lastFlashedTile = { tileId, action: result.action === 'created' ? 'created' : 'updated' };
    renderTiles();

    if (result.action === 'duplicate') {
      showToast(
        `${formatTileLabel(tileId)}: QR "${qrNumber}" already scanned here (once per tile)`,
        'updated',
      );
    } else {
      showToast(
        `${formatTileLabel(tileId)}: Recorded QR "${qrNumber}"`,
        'created',
      );
    }

    setTimeout(() => {
      lastFlashedTile = null;
      renderTiles();
    }, 1800);

    await closeScannerModal();
  } catch (err) {
    showToast(err?.message || 'Failed to save QR scan', 'error');
  } finally {
    isSubmittingScan = false;
    submitScanBtn.disabled = false;
  }
}

async function startCamera() {
  if (isScanningCamera) return;
  if (typeof window.Html5Qrcode === 'undefined') {
    cameraStatus.textContent = 'Camera library unavailable — use manual input.';
    return;
  }

  try {
    cameraStatus.textContent = 'Starting camera...';
    html5QrCode = new window.Html5Qrcode('qr-reader');
    await html5QrCode.start(
      { facingMode: 'environment' },
      { fps: 10, qrbox: { width: 220, height: 220 } },
      async (decodedText) => {
        if (!activeTileId || isSubmittingScan) return;
        await stopCamera();
        await submitScan(activeTileId, decodedText);
      },
      () => {},
    );
    isScanningCamera = true;
    startCameraBtn.classList.add('hidden');
    stopCameraBtn.classList.remove('hidden');
    cameraStatus.textContent = 'Point camera at QR code';
  } catch (err) {
    cameraStatus.textContent = `Camera unavailable (${err?.message || 'permission denied'}).`;
    isScanningCamera = false;
  }
}

async function stopCamera() {
  if (!html5QrCode || !isScanningCamera) {
    startCameraBtn.classList.remove('hidden');
    stopCameraBtn.classList.add('hidden');
    return;
  }
  try {
    await html5QrCode.stop();
    await html5QrCode.clear();
  } catch {
    // Ignore already-stopped camera errors
  } finally {
    isScanningCamera = false;
    html5QrCode = null;
    startCameraBtn.classList.remove('hidden');
    stopCameraBtn.classList.add('hidden');
    cameraStatus.textContent = 'Camera stopped';
  }
}

function openScannerModal(tileId) {
  activeTileId = tileId;
  modalTileBadge.textContent = formatTileLabel(tileId);
  qrInput.value = '';
  cameraStatus.textContent = 'Camera idle';
  scannerModal.classList.remove('hidden');
  setTimeout(() => qrInput.focus(), 60);
}

async function closeScannerModal() {
  await stopCamera();
  activeTileId = null;
  scannerModal.classList.add('hidden');
}

function initApp() {
  renderTiles();

  if (!isFirebaseConfigured(firebaseConfig)) {
    useFirebase = false;
    setupBanner.classList.remove('hidden');
    setConnectionStatus('demo', 'Demo Mode');
    return;
  }

  try {
    const app = initializeApp(firebaseConfig);
    db = getDatabase(app);
    useFirebase = true;
    setConnectionStatus('connected', 'Firebase Live');

    onValue(
      ref(db, COLLECTION_NAME),
      (snapshot) => {
        const val = snapshot.val() || {};
        const records = Object.values(val);
        rebuildTileMap(records);
      },
      (err) => {
        setConnectionStatus('error', 'Firebase Error');
        showToast(err?.message || 'Firebase sync error', 'error');
      },
    );
  } catch (err) {
    useFirebase = false;
    setConnectionStatus('error', 'Firebase Error');
    showToast(err?.message || 'Failed to initialize Firebase', 'error');
  }
}

manualScanForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!activeTileId) return;
  await submitScan(activeTileId, qrInput.value);
});

startCameraBtn.addEventListener('click', startCamera);
stopCameraBtn.addEventListener('click', stopCamera);
closeModalBtn.addEventListener('click', closeScannerModal);
scannerModal.addEventListener('click', (event) => {
  if (event.target === scannerModal) {
    closeScannerModal();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !scannerModal.classList.contains('hidden')) {
    closeScannerModal();
  }
});

initApp();
