// Firebase Web App configuration for project awareness2026-8b97c
export const firebaseConfig = {
  apiKey: 'AIzaSyCZ_i29oAG9yUKHkNg4QIF-c3UwyBS1dFA',
  authDomain: 'awareness2026-8b97c.firebaseapp.com',
  databaseURL: 'https://awareness2026-8b97c-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'awareness2026-8b97c',
  storageBucket: 'awareness2026-8b97c.firebasestorage.app',
  messagingSenderId: '202878287016',
  appId: '1:202878287016:web:099a43dc4bbec53803969d',
};

export function isFirebaseConfigured(config = firebaseConfig) {
  return Boolean(
    config &&
      config.apiKey &&
      !config.apiKey.startsWith('YOUR_') &&
      config.projectId &&
      !config.projectId.startsWith('YOUR_'),
  );
}
