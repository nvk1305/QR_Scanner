import {
  feedbackFirebaseConfig,
  isFeedbackFirebaseConfigured,
} from './feedback-firebase-config.js';

const FEEDBACK_COLLECTION = 'event_feedback';
const DEMO_STORAGE_KEY = 'insyte2026_event_feedback_demo';

const RATING_LABELS = {
  1: '1 / 5 · Poor',
  2: '2 / 5 · Fair',
  3: '3 / 5 · Good',
  4: '4 / 5 · Very Good',
  5: '5 / 5 · Excellent',
};

const RATING_KEY = 'overallRating';

const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const setupBanner = document.getElementById('setup-banner');
const feedbackForm = document.getElementById('feedback-form');
const ratingsError = document.getElementById('ratings-error');
const commentsBox = document.getElementById('comments-box');
const charCount = document.getElementById('char-count');
const submitBtn = document.getElementById('submit-feedback-btn');
const feedbackSuccess = document.getElementById('feedback-success');
const successSummary = document.getElementById('success-summary');
const anotherResponseBtn = document.getElementById('another-response-btn');
const toastContainer = document.getElementById('toast-container');

let useFirebase = false;
let isSubmitting = false;
let overallRating = 0;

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

function renderStars(previewValue = 0) {
  const group = document.querySelector(`.star-group[data-key="${RATING_KEY}"]`);
  const valueLabel = document.getElementById(`value-${RATING_KEY}`);
  const item = document.querySelector(`.rating-item[data-rating-key="${RATING_KEY}"]`);
  if (!group || !valueLabel || !item) return;

  const activeLimit = previewValue || overallRating;

  const buttons = group.querySelectorAll('.star-btn');
  buttons.forEach((btn) => {
    const val = Number(btn.dataset.value);
    const isFilled = val <= activeLimit;
    const isChecked = val === overallRating;
    btn.classList.toggle('active', isFilled);
    btn.classList.toggle('preview', previewValue > 0 && val <= previewValue);
    btn.setAttribute('aria-checked', isChecked ? 'true' : 'false');
  });

  if (previewValue > 0) {
    valueLabel.textContent = RATING_LABELS[previewValue];
    valueLabel.classList.add('rated');
  } else if (overallRating > 0) {
    valueLabel.textContent = RATING_LABELS[overallRating];
    valueLabel.classList.add('rated');
    item.classList.remove('rating-missing');
  } else {
    valueLabel.textContent = 'Not rated';
    valueLabel.classList.remove('rated');
  }
}

function setRating(value) {
  overallRating = value;
  renderStars(0);
  ratingsError.classList.add('hidden');
  ratingsError.textContent = '';
}

function initStarControls() {
  const group = document.querySelector(`.star-group[data-key="${RATING_KEY}"]`);
  if (!group) return;

  const buttons = Array.from(group.querySelectorAll('.star-btn'));
  buttons.forEach((btn, idx) => {
    const val = Number(btn.dataset.value);

    btn.addEventListener('mouseenter', () => renderStars(val));
    btn.addEventListener('focus', () => renderStars(val));
    btn.addEventListener('click', () => setRating(val));

    btn.addEventListener('keydown', (event) => {
      if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
        event.preventDefault();
        const next = buttons[Math.min(buttons.length - 1, idx + 1)];
        next.focus();
        setRating(Number(next.dataset.value));
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
        event.preventDefault();
        const prev = buttons[Math.max(0, idx - 1)];
        prev.focus();
        setRating(Number(prev.dataset.value));
      }
    });
  });

  group.addEventListener('mouseleave', () => renderStars(0));
  group.addEventListener('focusout', (event) => {
    if (!group.contains(event.relatedTarget)) {
      renderStars(0);
    }
  });

  renderStars(0);
}

function updateCharCount() {
  charCount.textContent = `${commentsBox.value.length} / 600`;
}

function validateForm() {
  const item = document.querySelector(`.rating-item[data-rating-key="${RATING_KEY}"]`);
  if (!overallRating) {
    item?.classList.add('rating-missing');
    ratingsError.textContent = 'Please select an overall rating before submitting.';
    ratingsError.classList.remove('hidden');
    document.querySelector(`.star-group[data-key="${RATING_KEY}"] .star-btn`)?.focus();
    return false;
  }

  item?.classList.remove('rating-missing');
  ratingsError.textContent = '';
  ratingsError.classList.add('hidden');
  return true;
}

function saveDemoFeedback(payload) {
  const existing = JSON.parse(localStorage.getItem(DEMO_STORAGE_KEY) || '[]');
  existing.push({ ...payload, submittedAt: Date.now() });
  localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(existing));
}

async function postFeedbackToFirebase(payload) {
  const baseUrl = feedbackFirebaseConfig.databaseURL.replace(/\/+$/, '');
  const endpoint = `${baseUrl}/${FEEDBACK_COLLECTION}.json`;

  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      ...payload,
      submittedAt: { '.sv': 'timestamp' },
    }),
  });

  if (!response.ok) {
    let errorMessage = `HTTP ${response.status}`;
    try {
      const errBody = await response.json();
      if (errBody?.error) errorMessage = errBody.error;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(errorMessage);
  }

  return response.json();
}

async function handleSubmit(event) {
  event.preventDefault();
  if (isSubmitting) return;
  if (!validateForm()) return;

  const comments = commentsBox.value.trim();
  const payload = {
    overallRating,
    comments,
    submittedAtIso: new Date().toISOString(),
  };

  isSubmitting = true;
  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting...';

  try {
    if (useFirebase) {
      await postFeedbackToFirebase(payload);
    } else {
      saveDemoFeedback(payload);
    }

    feedbackForm.classList.add('hidden');
    successSummary.textContent = `Thank you! Your anonymous rating of ${overallRating} / 5 has been recorded.`;
    feedbackSuccess.classList.remove('hidden');
    showToast('Feedback submitted successfully!', 'created');
  } catch (err) {
    showToast(err?.message || 'Could not submit feedback. Please try again.', 'error');
  } finally {
    isSubmitting = false;
    submitBtn.disabled = false;
    submitBtn.textContent = 'Submit Feedback';
  }
}

function resetForm() {
  feedbackForm.reset();
  overallRating = 0;
  renderStars(0);
  document.querySelector(`.rating-item[data-rating-key="${RATING_KEY}"]`)?.classList.remove('rating-missing');
  ratingsError.classList.add('hidden');
  updateCharCount();
  feedbackSuccess.classList.add('hidden');
  feedbackForm.classList.remove('hidden');
}

function initFirebase() {
  if (!isFeedbackFirebaseConfigured(feedbackFirebaseConfig)) {
    useFirebase = false;
    setupBanner.classList.remove('hidden');
    setConnectionStatus('demo', 'Demo Mode');
    return;
  }

  useFirebase = true;
  setConnectionStatus('connected', 'Ready');
}

commentsBox.addEventListener('input', updateCharCount);
feedbackForm.addEventListener('submit', handleSubmit);
anotherResponseBtn.addEventListener('click', resetForm);

initStarControls();
updateCharCount();
initFirebase();
