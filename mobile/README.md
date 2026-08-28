# Scan Matcher (mobile)

React Native (TypeScript) Android app for verifying handheld barcode scans
(Shipment Nbr / Location ID / Inventory ID) against Acumatica via OData, with
username/password accounts, an admin-gated Config tab, and scan logging to the
Express server.

**Full setup instructions are in the repository root `../README.md`.**

Quick start:

```bash
npm install
npm run android     # dev (device/emulator), Metro must be running
```

Module map:

- `src/verify/verify.ts` — pure, unit-tested verification logic (`npm test`)
- `src/api/odataClient.ts` — Acumatica OAuth2 (ROPC) + Generic Inquiry OData
  client (mirrors `acumatica_client.py`: token at `/identity/connect/token`,
  GI at `/t/{Tenant}/api/odata/gi/{GI_Name}`, Bearer auth, `{value:...}`
  unwrapping, line-level inquiry handling)
- `src/api/authClient.ts` — register / login / logout / session validation
  against the logging server
- `src/api/logClient.ts` — posts scan records (with the signed-in username) to
  the Express logging server
- `src/screens/` — Scan, Config (admin-gated), and Login (with logging-server
  URL bootstrap) screens
- `src/storage.ts` — AsyncStorage settings + keychain credentials + session
  persistence
- `src/sound.ts` — success/failure scan sound effects (`react-native-sound`,
  mp3s in `android/app/src/main/res/raw/`), gated by the Config "Scan sounds"
  toggle

Commands:

```bash
npm test             # 33 unit tests (verify logic + OData client)
npm run lint         # eslint
npx tsc --noEmit     # type check
```

No Android SDK is needed to test: `npm test`, `npm run lint`, and `tsc` run on
any machine with Node 22/24 LTS. Building an APK needs Android Studio / JDK 17
(`cd android && .\gradlew.bat assembleRelease`).