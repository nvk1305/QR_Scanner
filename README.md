# QR Tile Scanner (GitHub Pages + Firebase Realtime Database)

A mobile-friendly 17-tile QR scanner web app that saves timestamps to **Firebase Realtime Database** and hosts statically on **GitHub Pages**.

- **Upsert behavior**: Scanning a QR number updates its existing record (`tileId`, `tileName`, `lastScannedAt`, `scanCount + 1`) if it already exists, or creates a new record if it does not.
- **Real-time sync**: All 17 tiles stay synced in real time via `onValue`.

## Firebase Realtime Database Rules

In **Firebase Console → Build → Realtime Database → Rules**, allow read/write on `qr_scans`:

```json
{
  "rules": {
    "qr_scans": {
      ".read": true,
      ".write": true,
      "$qrKey": {
        ".validate": "newData.hasChildren(['qrNumber', 'tileId', 'scanCount']) && newData.child('tileId').isNumber() && newData.child('tileId').val() >= 1 && newData.child('tileId').val() <= 17"
      }
    }
  }
}
```
