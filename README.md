# Daily Record Overlay

Transparent Electron tray app for viewing today's local activity from `http://localhost:5600/api` (This is using ActivityWatch).

Meant for keeping myself on track and to view how much of what I've done in the day.

## Run

```powershell
npm install
npm start
```

The app only reads:
- `GET /0/buckets/`
- `GET /0/buckets/{bucket_id}/events`

It does not call write, delete, import, heartbeat, settings, or query endpoints.
