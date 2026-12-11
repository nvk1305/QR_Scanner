// Dedicated Firebase Web App configuration for the INSYTE 2026 Event Feedback form.
export const feedbackFirebaseConfig = {
  apiKey: 'AIzaSyCZ_i29oAG9yUKHkNg4QIF-c3UwyBS1dFA',
  authDomain: 'awareness2026-8b97c.firebaseapp.com',
  databaseURL: 'https://awareness2026-8b97c-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'awareness2026-8b97c',
  storageBucket: 'awareness2026-8b97c.firebasestorage.app',
  messagingSenderId: '202878287016',
  appId: '1:202878287016:web:8d056fbc52da271c03969d',
};

export function isFeedbackFirebaseConfigured(config = feedbackFirebaseConfig) {
  return Boolean(
    config &&
      config.apiKey &&
      !config.apiKey.startsWith('YOUR_') &&
      config.databaseURL &&
      !config.databaseURL.includes('YOUR_PROJECT_ID') &&
      config.projectId &&
      !config.projectId.startsWith('YOUR_'),
  );
}
