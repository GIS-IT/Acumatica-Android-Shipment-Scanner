/** Errors the OData client throws; the verifier maps them to outcomes. */
export class ODataAuthError extends Error {}
export class ODataNetworkError extends Error {}
export class ODataHttpError extends Error {}
/** Thrown when GI rows exist but are missing a column the check needs. */
export class ODataMissingFieldError extends Error {
  constructor(public readonly field: string) {
    super(`Generic Inquiry is missing the "${field}" column`);
  }
}

/** An authenticated operator session on this device. */
export interface AuthSession {
  username: string;
  token: string;
}

/** Connection settings entered on the Config screen. */
export interface Settings {
  /** Express logging server, e.g. http://192.168.1.50:3000 */
  serverUrl: string;
  /** SCAN_WRITE_TOKEN configured on the logging server. */
  writeToken: string;
  /** Acumatica instance base, e.g. https://graphicinformationsystems.acumatica.com */
  acumaticaBase: string;
  /** OAuth 2.0 client id (from Acumatica: System Management > OAuth). */
  clientId: string;
  clientSecret: string;
  /** OAuth scope, e.g. "api offline_access". */
  scope: string;
  /** OData v4 Generic Inquiry path, e.g. /t/{Tenant}/api/odata/gi/{GI_Name}. */
  odataEndpoint: string;
  username: string;
  password: string;
  /** Friendly name shown in the admin log. */
  deviceName: string;
  /** Play a success/failure sound after each verification. */
  soundEnabled: boolean;
}

/** The three values read from the barcode scanner. */
export interface ScanInputs {
  shipmentNbr: string;
  locationId: string;
  inventoryId: string;
}

/**
 * A single row returned by the Acumatica Generic Inquiry. Field values are
 * already unwrapped (Acumatica sometimes wraps them as {"value": ...}) and
 * keys keep their original spelling. Read values via pickField() in verify.ts.
 */
export type GIRecord = Record<string, unknown>;

export type VerifyStatus =
  | 'success'
  | 'shipment_not_found'
  | 'shipment_not_open'
  | 'location_mismatch'
  | 'inventory_not_on_shipment'
  | 'inventory_not_at_location'
  | 'no_open_quantity'
  | 'gi_missing_field'
  | 'connection_error'
  | 'auth_error';

export interface VerifyOutcome {
  status: VerifyStatus;
  /** Human-readable reason shown to the operator (and stored in the log). */
  reason: string;
  /** On success: the shipment row + matching line row from the GI. */
  shipment?: GIRecord;
  detail?: GIRecord;
  /** Checks performed, in order (for the admin log). */
  checks: string[];
  durationMs: number;
}

/** Compact "what matched" payload stored with successful logs. */
export interface MatchedInfo {
  shipmentNbr: string;
  shipmentType?: string;
  status?: string;
  customerName?: string;
  lineNbr?: number;
  qty?: number;
}

/** One record posted to the logging server. */
export interface ScanLogEntry {
  shipmentNbr: string;
  locationId: string;
  inventoryId: string;
  result: 'success' | 'failure';
  failureReason: string | null;
  matched: MatchedInfo | null;
  details: { device: string; checks: string[]; durationMs: number; errorKind?: string } | null;
  deviceId: string;
  deviceName: string;
  username: string;
  durationMs: number;
  ts: number;
}