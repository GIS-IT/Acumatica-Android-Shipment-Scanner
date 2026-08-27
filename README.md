# Scan Matcher — Acumatica Shipment Verification

React Native **Android** app that verifies handheld barcode scans against
[Acumatica](https://graphicinformationsystems.acumatica.com) via its **OData**
endpoint, plus a small **Node/Express logging server** with an admin web
dashboard that records every scan attempt.

The operator scans **Shipment Nbr → Location ID → Inventory ID**. The app checks
against Acumatica that:

1. the shipment exists and is **Open**,
2. the shipment's **Location ID matches** the scanned location,
3. the **Inventory ID is on the shipment** at that location,
4. the line has an **open quantity to ship**.

Success shows a green **MATCH** banner; any failure shows a red banner with the
reason. Every attempt (success *and* failure) is posted to the logging server
and visible in the admin dashboard.

---

## Layout

```
ScanMatcherAndroid/
├── mobile/     React Native app (TypeScript) — the Android handheld app
├── server/     Node/Express + SQLite logging server, admin dashboard at /
└── README.md   (this file)
```

## 1. Logging server (admin view)

Zero-compile: uses the SQLite module built into Node.js (22.5+, use 22/24 LTS).

```bash
cd server
npm install
npm start          # or: ADMIN_PASSWORD=secret npm start
```

Prints the **admin dashboard URL**, the **admin password**, and the
**scan write token** (the token is random unless you set `SCAN_WRITE_TOKEN`).

| Env var              | Default            | Purpose                                   |
| -------------------- | ------------------ | ----------------------------------------- |
| `PORT`               | `3000`             | HTTP port                                 |
| `ADMIN_PASSWORD`     | `changeme`         | Dashboard login                           |
| `SCAN_WRITE_TOKEN`   | random UUID        | Shared secret the app must send to log    |
| `DB_PATH`            | `server/data/scans.db` | SQLite file                           |
| `SERVER_SECRET`      | random             | Signs admin session tokens                |

Dashboard: `http://<server-ip>:3000` — login, filter by result/search/date,
stats cards (success rate, passed today, top failure reasons), CSV export.
Auto-refreshes every 30 s. Defaults come with loud warnings **change the
password before exposing it** to the shop floor.

## 2. Acumatica side (once)

The app authenticates the same way your existing `acumatica_client.py` does:

1. **OAuth 2.0 Resource Owner Password flow** — `POST {base}/identity/connect/token`
   with `grant_type=password`, the OAuth client id + secret, and the user's
   username/password (Acumatica: *System Management → Security → OAuth* to
   create a client id/secret; the app sends the credentials directly, scope
   `api offline_access`).
2. **Generic Inquiry via OData v4** — `GET {base}{ODataEndpoint}` with
   `Authorization: Bearer <token>`, e.g.
   `/t/Graphic%20Information%20Systems/api/odata/gi/zzSO-ShipmentLines`.

This app was built around the **`zzSO-ShipmentLines`** inquiry, which exposes
the shipment *lines* (one row per line). Each row should carry the shipment
number plus that line's **inventory id, location, quantity and status** so the
app can verify a scan against the correct line.

You'll need the **OData endpoint path** of your shipment Generic Inquiry
(in the `.env` of your existing integration) and the **OAuth client id/secret**.
Responses are parsed like the Python client: `{ "value": [...] }`, and field
values wrapped as `{"value": ...}` are unwrapped.

The GI should expose these columns (the app matches names case-insensitively,
so variants are fine):
- `ShipmentNbr` (required, used in the `$filter`)
- `InventoryID` (or `Inventory`) — the item on the shipment line
- `LocationID` (or `Location`) — the line's pick location
- `Status` (optional — if absent the shipment is assumed open)
- `QtyShipped` / `Quantity` (optional — used for the "open quantity" check)

If a needed column is missing, the scan fails with a clear
"Generic Inquiry is missing the … column" message instead of a confusing error.
If a column exists under a different name, the app can often match the scanned
value to whichever column holds it, but adding a properly-named column is
cleaner.

## 3. Android app

```bash
cd mobile
npm install
npm run android      # device/emulator with Metro running
```

Config (Config tab in the app, stored per device):
- **Acumatica**: base URL, **OAuth client id + secret**, scope
  (`api offline_access`), **OData endpoint** (GI path), username, password
  → "Test Acumatica connection"
- **Logging server**: `http://<server-ip>:3000` + the write token printed at server startup → "Test logging server"
- **Device**: a friendly device name shown in the admin log

Credentials (including the OAuth client secret) are stored in the OS keychain
(`react-native-keychain`); everything else in AsyncStorage. Each device gets a
persistent device ID shown as `Config > Device ID`.

### Handheld scanner
The app is optimized for **keyboard-wedge scanners** (bluetooth/USB scanners
that type the code and press Enter): focus starts on Shipment Nbr; each scan
auto-advances to the next field; after the third scan the check runs
automatically. A manual **Verify** button is there as a fallback. Feedback:
vibrate on success/failure, banner 4 s, fields auto-clear and refocus.

### Scan matching tolerance
- Case-insensitive; whitespace trimmed.
- Shipment number accepts type prefixes (`S000672` ≡ `000672`) and leading
  zeros (`672` ≡ `000672`).
- Location/inventory compare case-insensitively.

### Build a release APK
Requires JDK 17+ and the Android SDK (Android Studio).

```bash
cd mobile/android
.\gradlew.bat assembleRelease
# APK: app/build/outputs/apk/release/app-release.apk
```

> Note: `usesCleartextTraffic="true"` is set in the manifest so the app can
> reach a plain-HTTP logging server on the LAN in release builds. If the
> logging server is ever public, put it behind HTTPS and remove that flag.

## 4. How a scan flows

```
scanner → ScanScreen inputs
        → AcumaticaODataClient (Basic auth, v3/v4 response tolerant)
        → verifyScan()  (pure logic, unit-tested — src/verify/verify.test.ts)
        → outcome banner + vibration
        → POST /api/scans  (x-write-token)   ← server stores in SQLite
        → admin dashboard  (login, stats, filters, CSV)
```

## 5. Tests

```bash
cd mobile && npm test && npm run lint   # verify logic: 15 unit tests + tsc
cd server && npm test                   # API: 11 tests (node:test, in-memory DB)
```

## 6. Troubleshooting

- **"Authentication failed" / login rejected** — wrong OAuth client id/secret or
  user password. (Acumatica: System Management → Security → OAuth.)
- **"HTTP 404 — the OData endpoint was not found"** — the Generic Inquiry path is
  wrong. Check `ACUMATICA_ODATA_ENDPOINT` in your existing `.env` and mirror it
  in the app (e.g. `/t/Graphic%20Information%20Systems/api/odata/gi/zzSO-ShipmentLines`).
- **"Cannot reach Acumatica"** — check base URL, network; if on the Android
  emulator, ensure the emulator's DNS resolves the hostname (see the emulator
  DNS note below).
- **Emulator can't resolve `*.acumatica.com`** — start the emulator with an
  explicit DNS server:
  `emulator -avd <name> -dns-server 8.8.8.8` (or on a corporate network use your
  company DNS). `ping 8.8.8.8` works but `ping <hostname>` fails when the
  emulator's DNS is misconfigured.
- **"Generic Inquiry is missing the … column"** — add that column to the GI in
  Acumatica (Customization/Inquiry designer).
- **"Invalid write token on the server"** — copy the exact token from the
  server console into the app's Config.
- **Records in the app but nothing in the dashboard** — logging server URL
  unreachable from the device (Android blocks other machines' localhost — use
  the PC's LAN IP).
- **OData returns different fields** — open `$metadata`, adjust the `$select`
  lists in `mobile/src/api/odataClient.ts`.

## 7. Security notes

- Acumatica credentials live in the device keychain only; they never touch the
  logging server.
- The logging server accepts writes only with the shared write token; the
  dashboard requires the admin password (12 h expiring signed token).
- Internal-tool posture: default password `changeme` and cleartext HTTP are
  fine on a closed LAN, not on the internet.#   A c u m a t i c a - A n d r o i d - S h i p m e n t - S c a n n e r  
 