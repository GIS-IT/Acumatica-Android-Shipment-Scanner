# Scan Matcher (mobile)

React Native (TypeScript) Android app for verifying handheld barcode scans
(Shipment Nbr / Location ID / Inventory ID) against Acumatica via OData.

**Full setup instructions are in the repository root `../README.md`.**

Quick start:

```bash
npm install
npm run android     # dev (device/emulator), Metro must be running
```

- `src/verify/verify.ts` — pure, unit-tested verification logic (`npm test`)
- `src/api/odataClient.ts` — Acumatica OAuth2 (ROPC) + Generic Inquiry OData client
  (mirrors `acumatica_client.py`: token at `/identity/connect/token`, GI at
  `/t/{Tenant}/api/odata/gi/{GI_Name}`, Bearer auth, `{value:...}` unwrapping)
- `src/api/logClient.ts` — posts scan records to the Express logging server
- `src/screens/` — Scan + Config screens
- `src/storage.ts` — AsyncStorage settings + keychain credentials
- Needs no Android SDK to test: `npm test` and `npm run lint` run on any machine
  with Node 22/24 LTS. Building an APK needs Android Studio / JDK 17.