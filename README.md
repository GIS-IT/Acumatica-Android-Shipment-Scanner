# Scan Matcher — Acumatica Shipment Verification

A React Native **Android** app that verifies handheld barcode scans against
[Acumatica](https://graphicinformationsystems.acumatica.com) via its **OData**
endpoint, plus a **Node/Express logging server** with an admin web dashboard
that records every scan attempt and the operator who made it.

The operator scans **Shipment Nbr → Location ID → Inventory ID**. The app checks
against Acumatica that:

1. the shipment exists and is **active** (Open / Confirmed / In-Transit /
   Released — anything not Completed/Cancelled/Voided),
2. the shipment's **Location ID matches** the scanned location,
3. the **Inventory ID is on the shipment** at that location,
4. the line has an **open quantity to ship** (when the inquiry exposes qty).

Success shows a green **MATCH** banner (8 s); any failure shows a red banner
with the reason. Every attempt (success *and* failure) is posted to the logging
server with the signed-in operator's username and is visible in the admin
dashboard.

---

## Layout

```
ScanMatcherAndroid/
├── mobile/     React Native app (TypeScript) — the Android handheld app
├── server/     Node/Express + SQLite logging server, admin dashboard at /
└── README.md   (this file)
```

---

## 1. Logging server

Zero-compile: uses the SQLite module built into Node.js (**≥ 22.5**, use 22/24 LTS).

```bash
cd server
npm install
npm start
```

On startup the server prints the **admin dashboard URL**, the **admin
password**, and the **scan write token** the app must use to record scans.

> **Request logs** are written to `server/data/server.log` (not the console).
> This is deliberate: on Windows, writing to a console blocks the whole Node
> process whenever the console is in QuickEdit/selection mode (clicking in the
> window, or leaving it idle), which froze the server until someone pressed
> Enter. File logging keeps the server responsive. The startup banner still
> prints to the console.

| Env var              | Default                  | Purpose                                        |
| -------------------- | ------------------------ | ---------------------------------------------- |
| `PORT`               | `3000`                   | HTTP port                                      |
| `ADMIN_PASSWORD`     | `changeme`               | Web dashboard login                            |
| `SCAN_WRITE_TOKEN`   | random UUID              | Shared secret the app sends to record scans    |
| `DB_PATH`            | `server/data/scans.db`   | SQLite database file                           |
| `SERVER_SECRET`      | random                   | Signs admin session tokens                     |

**Master write token.** The server always accepts the write token
`15ded759-f4b8-493f-988b-6b5682f76bb5` in addition to whatever
`SCAN_WRITE_TOKEN` is set to. Use the master token on a fresh device to log
scans before you have configured `SCAN_WRITE_TOKEN`, or wherever a fixed
token is convenient.

### API endpoints

| Method | Path                 | Auth                | Purpose                              |
| ------ | -------------------- | ------------------- | ------------------------------------ |
| GET    | `/api/health`        | none                | Liveness probe                       |
| POST   | `/api/scans`         | write token header  | Record a scan result                 |
| POST   | `/api/users/register`| none                | Create an account (username/password)|
| POST   | `/api/users/login`   | none                | Sign in, returns a session token     |
| GET    | `/api/users/me`      | Bearer session      | Validate a session                   |
| POST   | `/api/users/logout`  | Bearer session      | Revoke the session                   |
| POST   | `/api/admin/login`   | none                | Dashboard login (admin password)     |
| GET    | `/api/scans`         | Bearer admin        | Paged scan log (filterable)          |
| GET    | `/api/scans/stats`   | Bearer admin        | Aggregate stats                      |
| GET    | `/api/scans/timeseries` | Bearer admin      | Daily totals for the chart           |
| GET    | `/api/scans/export.csv` | Bearer admin      | CSV export                          |

### Admin dashboard

`http://<server-ip>:3000` — password-protected (`ADMIN_PASSWORD`). Features:

- **Stat cards** — total scans, verified matches, mismatches, success rate,
  matches today.
- **Trend chart** — 7-day scan volume (match vs mismatch), via
  `/api/scans/timeseries`.
- **Filterable table** — every scan with **operator**, shipment, location,
  inventory, device, result, failure reason, and duration. Search covers
  shipment/location/inventory/operator/device/reason; filter by result and
  date range.
- **CSV export** — one click, respects the current filters.
- Auto-refreshes every 30 s.

The dashboard is an admin-only view (server-side auth). It is **not** the
same as the `admin` user account the app uses — see §3.

---

## 2. Acumatica side (one-time)

The app authenticates the same way your existing `acumatica_client.py` does:

1. **OAuth 2.0 Resource Owner Password flow** — `POST {base}/identity/connect/token`
   with `grant_type=password`, the OAuth client id + secret, and the user's
   username/password (Acumatica: *System Management → Security → OAuth* to
   create a client id/secret; scope `api offline_access`).
2. **Generic Inquiry via OData v4** — `GET {base}{ODataEndpoint}` with
   `Authorization: Bearer <token>`, e.g.
   `/t/Graphic%20Information%20Systems/api/odata/gi/zzSO-ShipmentLines`.

This app is built around the **`zzSO-ShipmentLines`** inquiry, which exposes
the shipment *lines* (one row per line). Each row should carry the shipment
number plus that line's **inventory id, location, quantity and status** so the
app can verify a scan against the correct line.

You need the **OData endpoint path** of your shipment Generic Inquiry (in the
`.env` of your existing integration) and the **OAuth client id/secret**.
Responses are parsed like the Python client: `{ "value": [...] }`, and field
values wrapped as `{"value": ...}` are unwrapped.

The GI should expose these columns (the app matches names case-insensitively,
so variants are fine):
- `ShipmentNbr` (required, used in the `$filter`)
- `InventoryID` (or `Inventory`) — the item on the shipment line
- `LocationID` (or `Location`) — the line's pick location
- `Status` (optional — if absent the shipment is assumed active)
- `QtyShipped` / `Quantity` (optional — used for the "open quantity" check)

If a needed column is missing, the scan fails with a clear
"Generic Inquiry is missing the … column" message instead of a confusing error.
If a column exists under a different name, the app can often match the scanned
value to whichever column holds it, but adding a properly-named column is
cleaner.

---

## 3. Android app

### Accounts & roles

- Accounts are **username + password only** (no email). Passwords are stored
  as **scrypt hashes** in the server database — never plaintext.
- The **first time** on a device you must enter the **logging server URL** on
  the login screen (e.g. `http://10.0.2.2:3000` on the Android emulator, or the
  PC's LAN IP `http://192.168.1.50:3000` on real devices). Save it, then create
  your account or sign in.
- Signing in stores a **session token** on the device. On launch the app
  re-validates it against the server.
- The **`admin`** account unlocks the admin-only configuration sections
  (Acumatica OData and Logging server / write token) in the **Config** tab.
  A non-admin sees only **Device** and **Account** (with Sign out) there.
- Every scan is recorded with the **signed-in operator's username**, which the
  admin dashboard displays.

### Running on a device / emulator

```bash
cd mobile
npm install
npm run android          # dev build against Metro
```

Emulator notes:
- Reach the host machine's logging server at `http://10.0.2.2:3000` (not
  `localhost`).
- If the emulator can't resolve `*.acumatica.com`, start it with an explicit
  DNS server: `emulator -avd <name> -dns-server 8.8.8.8`.

### Config tab (admin-only sections)

- **Acumatica OData** (admin only): base URL, **OAuth client id + secret**,
  scope (`api offline_access`), **OData endpoint** (GI path), username,
  password → "Test Acumatica connection".
- **Logging server** (admin only): `http://<server-ip>:3000` + the write token
  (either `SCAN_WRITE_TOKEN` or the master token) → "Test logging server".
- **Device** (everyone): a friendly device name shown in the admin log.
- **Account** (everyone): who is signed in + **Sign out**.

Credentials (including the OAuth client secret) are stored in the OS keychain
(`react-native-keychain`); everything else in AsyncStorage. Each device gets a
persistent device ID shown in the Config header.

### Handheld scanner

The app is optimized for **keyboard-wedge scanners** (Bluetooth/USB scanners
that type the code and press Enter): focus starts on Shipment Nbr; each scan
auto-advances to the next field; after the third scan the check runs
automatically. A manual **Verify** button is the fallback. Feedback: vibration
and a **success/failure sound** on verification, plus a match/mismatch banner
that stays **8 seconds**, then the fields auto-clear and refocus.

**Scan sounds** can be toggled off/on in Config → Device → **Scan sounds**.
The sounds are bundled as Android resources (`res/raw/scan_success.mp3`,
`res/raw/scan_failed.mp3` — sourced from `ScanSuccessful.mp3` /
`ScanFailed.mp3` at the repo root) and play through `react-native-sound`.

### Scan matching tolerance

- Case-insensitive; whitespace trimmed.
- Shipment number accepts type prefixes (`S000672` ≡ `000672`) and leading
  zeros (`672` ≡ `000672`).
- Location/inventory compare case-insensitively.
- A shipment whose `Status` is **Confirmed**/`In-Transit`/`Released`, or that
  has no status column, is treated as active — only Completed/Cancelled/Voided
  shipments are rejected.

### Build a release APK

Requires JDK 17+ and the Android SDK (Android Studio).

```bash
cd mobile/android
.\gradlew.bat assembleRelease
# APK: app/build/outputs/apk/release/app-release.apk
```

Install: `adb install -r <path>\app-release.apk`. The release build bundles the
JS bundle, so it runs without Metro.

> **Signing.** The default build signs with the **debug keystore**. For
> distribution, generate a real keystore (`keytool -genkeypair …`), create a
> `keystore.properties`, and point the `release` signingConfig at it.
>
> **Cleartext HTTP.** `usesCleartextTraffic="true"` is set in the manifest so
> the app can reach a plain-HTTP logging server on the LAN. If the logging
> server is ever public, put it behind HTTPS and remove that flag.

---

## 4. How a scan flows

```
scanner → ScanScreen inputs
        → AcumaticaODataClient (OAuth ROPC token + GI, value-wrapper tolerant)
        → verifyScan()  (pure logic, unit-tested — src/verify/verify.test.ts)
        → outcome banner (8 s) + vibration
        → POST /api/scans  (x-write-token: SCAN_WRITE_TOKEN or master token)
            with shipmentNbr, locationId, inventoryId, result, reason,
            matched, username, device — stored in SQLite
        → admin dashboard (login, stats, 7-day chart, filters, CSV)
```

---

## 5. Tests

```bash
cd mobile && npm test && npm run lint && npx tsc --noEmit   # 33 unit tests
cd server && npm test                                       # 19 API tests
```

Server tests use an in-memory/temp SQLite DB and cover auth (register/login/
logout/me), password hashing, the write token (including the master token),
scan round-trips, filters, stats, timeseries, and CSV export.

---

## 6. Troubleshooting

- **"Acumatica login failed"** — wrong OAuth client id/secret or user password.
  (Acumatica: System Management → Security → OAuth.)
- **"HTTP 404 — the OData endpoint was not found"** — the Generic Inquiry path
  is wrong. Check `ACUMATICA_ODATA_ENDPOINT` in your existing `.env` and mirror
  it in the app (e.g.
  `/t/Graphic%20Information%20Systems/api/odata/gi/zzSO-ShipmentLines`).
- **"Cannot reach Acumatica"** — check base URL, network, and (on the emulator)
  DNS (see below).
- **Emulator can't resolve `*.acumatica.com`** — start the emulator with
  `-dns-server 8.8.8.8` (or your corporate DNS). `ping 8.8.8.8` works but
  `ping <hostname>` fails when the emulator DNS is misconfigured.
- **"Generic Inquiry is missing the … column"** — add that column to the GI in
  Acumatica (Customization/Inquiry designer), or the app can often match the
  scanned value to whichever column holds it.
- **"Invalid write token" / scans not recorded** — set the app's write token to
  `SCAN_WRITE_TOKEN` printed at server startup, or to the master token
  `15ded759-f4b8-493f-988b-6b5682f76bb5`.
- **"Could not reach the logging server" on a fresh device** — set the server
  URL on the **login screen** (a new device has no saved URL yet). On the
  emulator use `http://10.0.2.2:3000`; on a phone use the PC's LAN IP.
- **Server freezes / admin panel loads slowly after idle** — on Windows this is
  the console's QuickEdit mode: clicking in or leaving the PowerShell/cmd window
  blocks `console.log`. Per-request logs now go to `server/data/server.log`, so
  the server can't freeze on the console. (Optionally disable QuickEdit in the
  console title-bar → Properties → Options → uncheck "QuickEdit Mode".)
- **Records in the app but nothing in the dashboard** — the logging server URL
  is unreachable from the device. Android blocks other machines' `localhost`,
  so use the PC's LAN IP.
- **OData returns different fields** — open the GI `$metadata`, adjust the
  column aliases in `mobile/src/verify/verify.ts` (`FIELDS` map).

---

## 7. Security notes

- **Passwords** (app accounts) are stored only as **scrypt hashes**; the admin
  dashboard password is an env var, never stored.
- **Acumatica credentials** live in the device keychain only; they never touch
  the logging server.
- The logging server accepts scan writes only with a valid write token (the
  configured `SCAN_WRITE_TOKEN` or the master token).
- The **admin-only** config sections (Acumatica + logging token) are visible
  only to the `admin` account; non-admins see only Device and Account.
- Admin dashboard sessions use expiring signed tokens (12 h).
- Internal-tool posture: default `ADMIN_PASSWORD=changeme` and cleartext HTTP
  are fine on a closed LAN, not on the internet.