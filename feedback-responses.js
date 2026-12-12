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
const statCommentsCount = document.getElementById('stat-comments-count');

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

function getRatingValue(item) {
  const raw = item.overallRating ?? item.ratings?.overallOrganization ?? item.averageRating;
  const num = Number(raw);
  return Number.isFinite(num) && num > 0 ? num : 0;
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

function updateSummary(items) {
  statTotal.textContent = String(items.length);

  const ratings = items.map(getRatingValue).filter((v) => v > 0);
  if (ratings.length === 0) {
    statOverallAvg.textContent = '—';
  } else {
    const avg = ratings.reduce((a, b) => a + b, 0) / ratings.length;
    statOverallAvg.textContent = `${avg.toFixed(2)} / 5`;
  }

  const withComments = items.filter((item) => (item.comments || '').trim().length > 0).length;
  statCommentsCount.textContent = String(withComments);
}

function getFilteredAndSorted() {
  const query = searchInput.value.trim().toLowerCase();
  const sortMode = sortSelect.value;

  const filtered = allResponses.filter((item) => {
    if (!query) return true;
    const comments = (item.comments || '').toLowerCase();
    return comments.includes(query);
  });

  filtered.sort((a, b) => {
    if (sortMode === 'oldest') return getTimestampMs(a) - getTimestampMs(b);
    if (sortMode === 'rating_desc') return getRatingValue(b) - getRatingValue(a);
    if (sortMode === 'rating_asc') return getRatingValue(a) - getRatingValue(b);
    return getTimestampMs(b) - getTimestampMs(a);
  });

  return filtered;
}

function renderTable() {
  const rows = getFilteredAndSorted();
  rowCount.textContent = `${rows.length} ${rows.length === 1 ? 'response' : 'responses'}`;
  updateSummary(allResponses);

  if (rows.length === 0) {
    responsesTbody.innerHTML = '';
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 4;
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
    const rating = getRatingValue(item);

    const cells = [
      { text: String(index + 1) },
      { text: rating ? `${rating} ★` : '—', className: 'fw-bold' },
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

  const exportRows = rows.map((item, idx) => ({
    '#': idx + 1,
    'Overall Rating (1-5)': getRatingValue(item) || '',
    'Comments / Suggestions': item.comments || '',
    'Submitted At': formatDate(item),
  }));

  const dateStamp = new Date().toISOString().slice(0, 10);

  if (typeof window.XLSX !== 'undefined') {
    const worksheet = window.XLSX.utils.json_to_sheet(exportRows);
    worksheet['!cols'] = [
      { wch: 6 },
      { wch: 22 },
      { wch: 55 },
      { wch: 24 },
    ];
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, 'INSYTE 2026 Feedback');
    window.XLSX.writeFile(workbook, `insyte-2026-feedback-${dateStamp}.xlsx`);
    showToast(`Downloaded ${rows.length} responses as Excel (.xlsx).`, 'created');
    return;
  }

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
