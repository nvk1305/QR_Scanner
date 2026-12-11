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

const RATING_KEYS = [
  'overallOrganization',
  'scheduleCoordination',
  'venueAndFlow',
  'registrationExperience',
  'volunteerSupport',
];

const connectionPill = document.getElementById('connection-pill');
const connectionText = document.getElementById('connection-text');
const setupBanner = document.getElementById('setup-banner');
const feedbackForm = document.getElementById('feedback-form');
const attendeeInput = document.getElementById('attendee-id');
const attendeeError = document.getElementById('attendee-error');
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

const ratingsState = {
  overallOrganization: 0,
  scheduleCoordination: 0,
  venueAndFlow: 0,
  registrationExperience: 0,
  volunteerSupport: 0,
};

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

function renderStarGroup(key, previewValue = 0) {
  const group = document.querySelector(`.star-group[data-key="${key}"]`);
  const valueLabel = document.getElementById(`value-${key}`);
  const item = document.querySelector(`.rating-item[data-rating-key="${key}"]`);
  if (!group || !valueLabel || !item) return;

  const selected = ratingsState[key] || 0;
  const activeLimit = previewValue || selected;

  const buttons = group.querySelectorAll('.star-btn');
  buttons.forEach((btn) => {
    const val = Number(btn.dataset.value);
    const isFilled = val <= activeLimit;
    const isChecked = val === selected;
    btn.classList.toggle('active', isFilled);
    btn.classList.toggle('preview', previewValue > 0 && val <= previewValue);
    btn.setAttribute('aria-checked', isChecked ? 'true' : 'false');
  });

  if (previewValue > 0) {
    valueLabel.textContent = RATING_LABELS[previewValue];
    valueLabel.classList.add('rated');
  } else if (selected > 0) {
    valueLabel.textContent = RATING_LABELS[selected];
    valueLabel.classList.add('rated');
    item.classList.remove('rating-missing');
  } else {
    valueLabel.textContent = 'Not rated';
    valueLabel.classList.remove('rated');
  }
}

function setRating(key, value) {
  ratingsState[key] = value;
  renderStarGroup(key, 0);
  if (RATING_KEYS.every((k) => ratingsState[k] > 0)) {
    ratingsError.classList.add('hidden');
    ratingsError.textContent = '';
  }
}

function initStarControls() {
  RATING_KEYS.forEach((key) => {
    const group = document.querySelector(`.star-group[data-key="${key}"]`);
    if (!group) return;

    const buttons = Array.from(group.querySelectorAll('.star-btn'));
    buttons.forEach((btn, idx) => {
      const val = Number(btn.dataset.value);

      btn.addEventListener('mouseenter', () => renderStarGroup(key, val));
      btn.addEventListener('focus', () => renderStarGroup(key, val));
      btn.addEventListener('click', () => setRating(key, val));

      btn.addEventListener('keydown', (event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
          event.preventDefault();
          const next = buttons[Math.min(buttons.length - 1, idx + 1)];
          next.focus();
          setRating(key, Number(next.dataset.value));
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
          event.preventDefault();
          const prev = buttons[Math.max(0, idx - 1)];
          prev.focus();
          setRating(key, Number(prev.dataset.value));
        }
      });
    });

    group.addEventListener('mouseleave', () => renderStarGroup(key, 0));
    group.addEventListener('focusout', (event) => {
      if (!group.contains(event.relatedTarget)) {
        renderStarGroup(key, 0);
      }
    });

    renderStarGroup(key, 0);
  });
}

function updateCharCount() {
  const len = commentsBox.value.length;
  charCount.textContent = `${len} / 600`;
}

function validateForm() {
  let isValid = true;
  const attendee = attendeeInput.value.trim();

  if (!attendee) {
    attendeeError.textContent = 'Please enter your Registration ID or Name.';
    attendeeError.classList.remove('hidden');
    attendeeInput.classList.add('input-invalid');
    isValid = false;
  } else {
    attendeeError.textContent = '';
    attendeeError.classList.add('hidden');
    attendeeInput.classList.remove('input-invalid');
  }

  const missingKeys = RATING_KEYS.filter((key) => !ratingsState[key]);
  RATING_KEYS.forEach((key) => {
    const item = document.querySelector(`.rating-item[data-rating-key="${key}"]`);
    if (item) {
      item.classList.toggle('rating-missing', !ratingsState[key]);
    }
  });

  if (missingKeys.length > 0) {
    ratingsError.textContent = `Please rate all ${RATING_KEYS.length} aspects of the event before submitting.`;
    ratingsError.classList.remove('hidden');
    isValid = false;
  } else {
    ratingsError.textContent = '';
    ratingsError.classList.add('hidden');
  }

  if (!isValid) {
    if (!attendee) {
      attendeeInput.focus();
    } else {
      const firstMissing = document.querySelector(`.star-group[data-key="${missingKeys[0]}"] .star-btn`);
      firstMissing?.focus();
    }
  }

  return isValid;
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

  const attendee = attendeeInput.value.trim();
  const comments = commentsBox.value.trim();
  const averageRating = Number(
    (
      RATING_KEYS.reduce((sum, key) => sum + ratingsState[key], 0) /
      RATING_KEYS.length
    ).toFixed(2),
  );

  const payload = {
    attendee,
    ratings: { ...ratingsState },
    averageRating,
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
    successSummary.textContent = `Thanks, ${attendee}! Your average rating of ${averageRating} / 5 has been recorded.`;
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
  RATING_KEYS.forEach((key) => {
    ratingsState[key] = 0;
    renderStarGroup(key, 0);
    const item = document.querySelector(`.rating-item[data-rating-key="${key}"]`);
    item?.classList.remove('rating-missing');
  });
  attendeeError.classList.add('hidden');
  ratingsError.classList.add('hidden');
  attendeeInput.classList.remove('input-invalid');
  updateCharCount();
  feedbackSuccess.classList.add('hidden');
  feedbackForm.classList.remove('hidden');
  attendeeInput.focus();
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

attendeeInput.addEventListener('input', () => {
  if (attendeeInput.value.trim()) {
    attendeeError.classList.add('hidden');
    attendeeInput.classList.remove('input-invalid');
  }
});

commentsBox.addEventListener('input', updateCharCount);
feedbackForm.addEventListener('submit', handleSubmit);
anotherResponseBtn.addEventListener('click', resetForm);

initStarControls();
updateCharCount();
initFirebase();
