import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import {
  getDatabase,
  onValue,
  ref,
} from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import {
  feedbackFirebaseConfig,
  isFeedbackFirebaseConfigured,
} from './feedback-firebase-config.js';

const FEEDBACK_COLLECTION = 'event_feedback';
const DEMO_STORAGE_KEY = 'insyte2026_event_feedback_demo';

const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const setupBanner = document.getElementById('setup-banner');
const searchInput = document.getElementById('search-input');
const sortSelect = document.getElementById('sort-select');
const rowCount = document.getElementById('row-count');
const exportExcelBtn = document.getElementById('export-excel-btn');
const responsesTbody = document.getElementById('responses-tbody');
const toastContainer = document.getElementById('toast-container');

const statTotal = document.getElementById('stat-total');
const statOverallAvg = document.getElementById('stat-overall-avg');
const statOrgAvg = document.getElementById('stat-org-avg');
const statSchedAvg = document.getElementById('stat-sched-avg');
const statVenueAvg = document.getElementById('stat-venue-avg');

let allResponses = [];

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

function getTimestampMs(item) {
  if (typeof item.submittedAt === 'number') return item.submittedAt;
  if (item.submittedAtIso) {
    const ms = new Date(item.submittedAtIso).getTime();
    if (!Number.isNaN(ms)) return ms;
  }
  return 0;
}

function formatDate(item) {
  const ms = getTimestampMs(item);
  if (!ms) return '—';
  return new Date(ms).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function computeAvg(items, getter) {
  const vals = items.map(getter).filter((v) => typeof v === 'number' && v > 0);
  if (vals.length === 0) return '—';
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return `${avg.toFixed(2)} / 5`;
}

function updateSummary(items) {
  statTotal.textContent = String(items.length);
  statOverallAvg.textContent = computeAvg(items, (r) => Number(r.averageRating));
  statOrgAvg.textContent = computeAvg(items, (r) => Number(r.ratings?.overallOrganization));
  statSchedAvg.textContent = computeAvg(items, (r) => Number(r.ratings?.scheduleCoordination));
  statVenueAvg.textContent = computeAvg(items, (r) => Number(r.ratings?.venueAndFlow));
}

function getFilteredAndSorted() {
  const query = searchInput.value.trim().toLowerCase();
  const sortMode = sortSelect.value;

  const filtered = allResponses.filter((item) => {
    if (!query) return true;
    const attendee = (item.attendee || '').toLowerCase();
    const comments = (item.comments || '').toLowerCase();
    return attendee.includes(query) || comments.includes(query);
  });

  filtered.sort((a, b) => {
    if (sortMode === 'oldest') return getTimestampMs(a) - getTimestampMs(b);
    if (sortMode === 'rating_desc') return (b.averageRating || 0) - (a.averageRating || 0);
    if (sortMode === 'rating_asc') return (a.averageRating || 0) - (b.averageRating || 0);
    return getTimestampMs(b) - getTimestampMs(a);
  });

  return filtered;
}

function renderStarsBadge(val) {
  const num = Number(val);
  if (!num) return '—';
  return `${num} ★`;
}

function renderTable() {
  const rows = getFilteredAndSorted();
  rowCount.textContent = `${rows.length} ${rows.length === 1 ? 'response' : 'responses'}`;
  updateSummary(allResponses);

  if (rows.length === 0) {
    responsesTbody.innerHTML = '';
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 10;
    td.className = 'empty-state';
    td.textContent = allResponses.length === 0
      ? 'No feedback responses submitted yet.'
      : 'No responses match your search.';
    tr.appendChild(td);
    responsesTbody.appendChild(tr);
    return;
  }

  responsesTbody.innerHTML = '';
  rows.forEach((item, index) => {
    const tr = document.createElement('tr');
    const r = item.ratings || {};

    const cells = [
      { text: String(index + 1) },
      { text: item.attendee || '—', className: 'sticky-col fw-bold' },
      { text: renderStarsBadge(r.overallOrganization) },
      { text: renderStarsBadge(r.scheduleCoordination) },
      { text: renderStarsBadge(r.venueAndFlow) },
      { text: renderStarsBadge(r.registrationExperience) },
      { text: renderStarsBadge(r.volunteerSupport) },
      { text: item.averageRating ? `${Number(item.averageRating).toFixed(2)}` : '—', className: 'fw-bold' },
      { text: item.comments || '—', className: 'comment-cell' },
      { text: formatDate(item), className: 'cell-ts' },
    ];

    cells.forEach((cell) => {
      const td = document.createElement('td');
      if (cell.className) td.className = cell.className;
      td.textContent = cell.text;
      tr.appendChild(td);
    });

    responsesTbody.appendChild(tr);
  });
}

function escapeCsvCell(value) {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function downloadExcel() {
  const rows = getFilteredAndSorted();
  if (rows.length === 0) {
    showToast('No responses to export.', 'updated');
    return;
  }

  const exportRows = rows.map((item, idx) => {
    const r = item.ratings || {};
    return {
      '#': idx + 1,
      'Registration ID / Name': item.attendee || '',
      'Overall Event Organisation (1-5)': r.overallOrganization ?? '',
      'Schedule & Event Coordination (1-5)': r.scheduleCoordination ?? '',
      'Venue, Setup & Crowd Flow (1-5)': r.venueAndFlow ?? '',
      'Registration & Check-in Experience (1-5)': r.registrationExperience ?? '',
      'Staff & Volunteer Support (1-5)': r.volunteerSupport ?? '',
      'Average Rating': item.averageRating ?? '',
      'Comments / Suggestions': item.comments || '',
      'Submitted At': formatDate(item),
    };
  });

  const dateStamp = new Date().toISOString().slice(0, 10);

  if (typeof window.XLSX !== 'undefined') {
    const worksheet = window.XLSX.utils.json_to_sheet(exportRows);
    worksheet['!cols'] = [
      { wch: 5 },
      { wch: 26 },
      { wch: 26 },
      { wch: 30 },
      { wch: 28 },
      { wch: 32 },
      { wch: 26 },
      { wch: 14 },
      { wch: 45 },
      { wch: 22 },
    ];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, 'INSYTE 2026 Feedback');
    window.XLSX.writeFile(workbook, `insyte-2026-feedback-${dateStamp}.xlsx`);
    showToast(`Downloaded ${rows.length} responses as Excel (.xlsx).`, 'created');
    return;
  }

  // Fallback to UTF-8 BOM CSV (opens cleanly in Excel) if SheetJS CDN is unavailable
  const headers = Object.keys(exportRows[0]);
  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...exportRows.map((row) => headers.map((h) => escapeCsvCell(row[h])).join(',')),
  ];
  const blob = new Blob([`\uFEFF${csvLines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `insyte-2026-feedback-${dateStamp}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  showToast(`Downloaded ${rows.length} responses as CSV.`, 'created');
}

function loadDemoResponses() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    allResponses = raw ? JSON.parse(raw) : [];
  } catch {
    allResponses = [];
  }
  renderTable();
}

function initFirebase() {
  if (!isFeedbackFirebaseConfigured(feedbackFirebaseConfig)) {
    setupBanner.classList.remove('hidden');
    setConnectionStatus('demo', 'Demo Mode');
    loadDemoResponses();
    return;
  }

  try {
    const app = initializeApp(feedbackFirebaseConfig);
    const db = getDatabase(app);
    setConnectionStatus('connected', 'Firebase Live');

    onValue(
      ref(db, FEEDBACK_COLLECTION),
      (snapshot) => {
        const val = snapshot.val() || {};
        allResponses = Object.values(val);
        renderTable();
      },
      (err) => {
        setConnectionStatus('error', 'Firebase Error');
        showToast(err?.message || 'Failed to sync feedback responses', 'error');
      },
    );
  } catch (err) {
    setConnectionStatus('error', 'Firebase Error');
    showToast(err?.message || 'Failed to initialize Firebase', 'error');
  }
}

searchInput.addEventListener('input', renderTable);
sortSelect.addEventListener('change', renderTable);
exportExcelBtn.addEventListener('click', downloadExcel);

initFirebase();
