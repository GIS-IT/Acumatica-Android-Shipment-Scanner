import {
  GIRecord,
  MatchedInfo,
  ODataAuthError,
  ODataHttpError,
  ODataMissingFieldError,
  ODataNetworkError,
  ScanInputs,
  VerifyOutcome,
  VerifyStatus,
} from '../types';

export {
  ODataAuthError,
  ODataNetworkError,
  ODataHttpError,
  ODataMissingFieldError,
} from '../types';

/**
 * The lookup surface the verifier needs. The OData client implements this;
 * tests provide a fake. Methods throw ODataAuthError / ODataNetworkError /
 * ODataHttpError on transport problems; ODataMissingFieldError when a required
 * column is absent from the Generic Inquiry.
 */
export interface ODataLookup {
  /** All GI rows whose shipment number could match (client already tried raw/typed/zero-padded variants). */
  getShipments(nbr: string): Promise<GIRecord[]>;
  /** GI rows for the shipment that also match the inventory id. */
  getShipmentDetails(
    shipmentNbr: string,
    shipmentType: string,
    inventoryId: string,
  ): Promise<GIRecord[]>;
}

const CLOSED_STATUSES = new Set(['completed', 'cancelled', 'void', 'voided']);
/** Clearly-active statuses; anything not closed (incl. unknown) is treated as open. */
const ACTIVE_STATUSES = new Set(['open', 'confirmed', 'in-transit', 'released']);

export function pickField(record: GIRecord | undefined | null, names: readonly string[]): unknown {
  if (!record) return undefined;
  const byKey: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    byKey[key.toLowerCase()] = value;
  }
  for (const name of names) {
    const raw = byKey[name.toLowerCase()];
    if (raw !== undefined) {
      if (raw !== null && typeof raw === 'object' && 'value' in (raw as object)) {
        return (raw as { value: unknown }).value;
      }
      return raw;
    }
  }
  return undefined;
}

export function hasField(record: GIRecord | undefined | null, names: readonly string[]): boolean {
  return pickField(record, names) !== undefined;
}

/** The column names present in a GI row (top-level keys). */
export function recordColumns(record: GIRecord | undefined | null): string[] {
  return record ? Object.keys(record) : [];
}

// Columns we never want to guess a location/inventory from by value alone.
const IGNORE_COLUMNS_FOR_VALUE_MATCH = new Set([
  'shipmentnbr', 'shipmenttype', 'status', 'ordernbr', 'customerordernbr',
  'trackingnumber', 'packagenbr', 'weight', 'volume', 'freight', 'carrier',
  'shipvia', 'carrierref', 'internalref', 'description', 'notes',
]);

/**
 * When the GI doesn't expose a known column for a field (e.g. LocationID),
 * find the single column whose value equals the scanned value. This tolerates
 * differently-named columns. Returns null when absent or ambiguous.
 */
export function findMatchingColumn(
  record: GIRecord | undefined | null,
  target: string,
): { key: string; value: unknown } | null {
  if (!record || !target) return null;
  const matches: { key: string; value: unknown }[] = [];
  for (const key of Object.keys(record)) {
    if (IGNORE_COLUMNS_FOR_VALUE_MATCH.has(key.toLowerCase())) continue;
    const value = pickField(record, [key]);
    if (canonicalEqual(String(value ?? ''), target)) {
      matches.push({ key, value });
    }
  }
  return matches.length === 1 ? matches[0] : null;
}

/** Case-insensitive compare; for all-digit values leading zeros are ignored. */
export function canonicalEqual(a: string | undefined, b: string | undefined): boolean {
  const x = String(a ?? '').trim().toUpperCase();
  const y = String(b ?? '').trim().toUpperCase();
  if (x === y) return true;
  const numeric = (s: string) => /^\d+$/.test(s);
  if (numeric(x) && numeric(y)) {
    return x.replace(/^0+/, '') === y.replace(/^0+/, '');
  }
  return false;
}

/** Strip an alphabetic shipment-type prefix (e.g. "S000672" -> "000672"). */
export function stripTypePrefix(nbr: string): string {
  const s = String(nbr ?? '').trim();
  return /^[A-Za-z]+/.test(s) ? s.replace(/^[A-Za-z]+/, '') : s;
}

/** Zero-pad all-digit numbers to 6 digits ("672" -> "000672"), or return the input. */
export function padToSix(nbr: string): string {
  const s = String(nbr ?? '').trim();
  if (/^\d+$/.test(s)) {
    return s.padStart(6, '0');
  }
  return s;
}

/** Build the list of shipment-number variants a barcode might carry. */
export function shipmentCandidates(raw: string): string[] {
  const s = String(raw ?? '').trim();
  const out = [s];
  const stripped = stripTypePrefix(s);
  if (stripped !== s && stripped.length > 0) out.push(stripped);
  const padded = padToSix(stripped || s);
  if (!out.includes(padded) && padded.length > 0) out.push(padded);
  return out;
}

// Column aliases the Generic Inquiry might use for each logical field.
const FIELDS = {
  shipmentNbr: ['ShipmentNbr', 'ShipmentNumber'],
  shipmentType: ['ShipmentType', 'Type'],
  status: ['Status', 'ShipmentStatus'],
  location: [
    'LocationID', 'Location', 'WarehouseLocationID', 'ShipmentLocation',
    'WarehouseLocation', 'DestinationSiteID', 'SiteID', 'FromLocationID',
    'ToLocationID', 'PickLocation',
  ],
  inventory: ['InventoryID', 'Inventory', 'ItemID', 'StockItemID', 'StockItem', 'InventoryItem'],
  qty: ['QtyShipped', 'Quantity', 'Qty', 'ShippedQty', 'OpenQty'],
  lineNbr: ['LineNbr', 'LineNumber'],
  customerName: ['CustomerName', 'Customer', 'BillToCustomerName'],
} as const;

/** Shipment-level rows are expected to expose a location; if a row lacks one,
 *  it's probably a header line, so prefer rows that carry location/inventory. */
export function isLineRow(record: GIRecord | undefined | null): boolean {
  if (!record) return false;
  const hasLoc = hasField(record, FIELDS.location);
  const hasInv = hasField(record, FIELDS.inventory);
  return hasLoc || hasInv;
}

function missingField(
  checks: string[],
  fieldLabel: string,
  columns: readonly string[],
  record?: GIRecord | null,
): VerifyOutcome {
  const available = record ? recordColumns(record) : [];
  checks.push(`✗ "${fieldLabel}" column not present in the Generic Inquiry`);
  const reason =
    `The Generic Inquiry is missing a "${fieldLabel}" column ` +
    `(looked for ${columns.join(', ')}). ` +
    (available.length
      ? `Columns currently in the inquiry: ${available.join(', ')}. `
      : '') +
    'Add the column in the Acumatica Generic Inquiry designer, or the scan cannot be fully verified.';
  return { status: 'gi_missing_field', reason, checks, durationMs: 0 };
}

/**
 * Core verification logic. Pure: all external I/O is behind `lookup`, so this
 * is fully unit-testable without a device or a network.
 */
export async function verifyScan(input: ScanInputs, lookup: ODataLookup): Promise<VerifyOutcome> {
  const start = Date.now();
  const shipmentNbr = String(input.shipmentNbr ?? '').trim();
  const locationId = String(input.locationId ?? '').trim();
  const inventoryId = String(input.inventoryId ?? '').trim();
  const checks: string[] = [];

  const done = (status: VerifyStatus, reason: string, extra?: Partial<VerifyOutcome>): VerifyOutcome => ({
    status,
    reason,
    checks,
    durationMs: Date.now() - start,
    ...extra,
  });

  try {
    if (!shipmentNbr || !locationId || !inventoryId) {
      return done('shipment_not_found', 'Incomplete scan — all three values are required');
    }

    // 1. Find the shipment.
    let shipments: GIRecord[];
    try {
      shipments = await lookup.getShipments(shipmentNbr);
    } catch (err) {
      return done(mapError(err), `Acumatica lookup failed: ${mapError(err)}`);
    }
    checks.push(`lookup shipment "${shipmentNbr}" → ${shipments.length} result(s)`);

    if (shipments.length === 0) {
      return done('shipment_not_found', `Shipment ${shipmentNbr} was not found in Acumatica`);
    }

// 2. Pick a usable shipment: fail only if every result is a closed status
    //    (Completed/Cancelled/Void). Open, Confirmed, In-Transit, Released, or
    //    a missing Status are all treated as active — "Confirmed" is a valid
    //    shippable Acumatica status.
    const usable = shipments.filter(s => {
      const status = String(pickField(s, FIELDS.status) ?? '').trim().toLowerCase();
      return status === '' || !CLOSED_STATUSES.has(status);
    });
    if (usable.length === 0) {
      const candStatus = String(pickField(shipments[0], FIELDS.status) ?? '').trim();
      return done(
        'shipment_not_open',
        `Shipment ${shipmentNbr} is ${candStatus}`,
        { shipment: shipments[0] },
      );
    }
    const active = usable.filter(s => {
      const status = String(pickField(s, FIELDS.status) ?? '').trim().toLowerCase();
      return status === '' || ACTIVE_STATUSES.has(status);
    });
    // Line-level inquiries return one row per shipment line; header rows lack
    // location/inventory. Prefer a line row whose location matches the scan,
    // else the first line row, else any header row.
    const lineRows = active.filter(s => isLineRow(s));
    const locationMatch = lineRows.filter(s =>
      canonicalEqual(String(pickField(s, FIELDS.location) ?? ''), locationId),
    );
    const pool =
      locationMatch.length > 0 ? locationMatch : lineRows.length > 0 ? lineRows : active;
    const candidate = pool[0] ?? usable[0];
    const candStatus = String(pickField(candidate, FIELDS.status) ?? '').trim();
    checks.push(
      `candidate ${String(pickField(candidate, FIELDS.shipmentNbr) ?? '')} status=${candStatus || '(not in GI, assuming open)'}`,
    );

// 3. Location on the shipment must equal the scanned location. If the GI
    //    has no recognized location column, fall back to finding whichever
    //    column holds the scanned value (handles renamed columns).
    let shipLocationRaw: unknown;
    if (hasField(candidate, FIELDS.location)) {
      shipLocationRaw = pickField(candidate, FIELDS.location);
    } else {
      const byValue = findMatchingColumn(candidate, locationId);
      if (byValue) {
        shipLocationRaw = byValue.value;
        checks.push(`no recognized location column; matched "${byValue.key}" by value`);
      } else {
        return missingField(checks, 'LocationID', FIELDS.location, candidate);
      }
    }
const shipLocation = String(shipLocationRaw ?? '').trim();
    checks.push(`shipment location "${shipLocation}" vs scanned "${locationId}"`);
    if (!canonicalEqual(shipLocation, locationId)) {
      return done(
        'location_mismatch',
        `Location mismatch: ${String(pickField(candidate, FIELDS.shipmentNbr) ?? '')} ships from "${shipLocation || '(not set)'}", you scanned "${locationId}"`,
        { shipment: candidate },
      );
    }

    // 4. The inventory id must be on the shipment.
    let lines: GIRecord[];
    try {
      lines = await lookup.getShipmentDetails(
        String(pickField(candidate, FIELDS.shipmentNbr) ?? ''),
        String(pickField(candidate, FIELDS.shipmentType) ?? ''),
        inventoryId,
      );
    } catch (err) {
      if (err instanceof ODataMissingFieldError) {
        return missingField(checks, 'InventoryID', FIELDS.inventory);
      }
      return done(mapError(err), `Acumatica lookup failed: ${mapError(err)}`);
    }
    checks.push(`lookup inventory "${inventoryId}" → ${lines.length} line(s)`);

    if (lines.length === 0) {
      return done(
        'inventory_not_on_shipment',
        `Inventory ID ${inventoryId} is not on shipment ${shipmentNbr}`,
        { shipment: candidate },
      );
    }

    // 5. The matched line's location must equal the scanned location.
    const line = lines[0];
    if (hasField(line, FIELDS.location)) {
      const lineLocation = String(pickField(line, FIELDS.location) ?? '').trim();
      checks.push(`line location "${lineLocation}" vs scanned "${locationId}"`);
      if (lineLocation && !canonicalEqual(lineLocation, locationId)) {
        return done(
          'inventory_not_at_location',
          `Inventory ${inventoryId} is on ${shipmentNbr} but at location "${lineLocation}", not "${locationId}"`,
          { shipment: candidate, detail: line },
        );
      }
    } else {
      const byValue = findMatchingColumn(line, locationId);
      if (byValue) {
        checks.push(`line location matched "${byValue.key}" by value`);
      } else if (hasField(candidate, FIELDS.location)) {
        // Line row lacks a location but the shipment row has one — already checked above.
        checks.push('line has no location column; relying on shipment location check');
      }
    }

    // 6. If the GI exposes a quantity column, there must be an open quantity.
    //    (Some inquiries don't include qty — in that case the check is skipped.)
    if (hasField(line, FIELDS.qty)) {
      const qty = Number(pickField(line, FIELDS.qty) ?? 0);
      checks.push(`line qty ${qty}`);
      if (!(qty > 0)) {
        return done(
          'no_open_quantity',
          `Inventory ${inventoryId} on ${shipmentNbr} has no open quantity to ship`,
          { shipment: candidate, detail: line },
        );
      }
    } else {
      checks.push('no quantity column in the inquiry; skipping open-quantity check');
    }

    return done('success', 'MATCH — all values verified against Acumatica', {
      shipment: candidate,
      detail: line,
    });
  } catch (err) {
    return done('connection_error', `Unexpected error: ${String(err)}`);
  }
}

function mapError(err: unknown): VerifyStatus {
  if (err instanceof ODataAuthError) return 'auth_error';
  if (err instanceof ODataNetworkError || err instanceof ODataHttpError) return 'connection_error';
  return 'connection_error';
}

/** Build the "matched" info stored on successful logs. */
export function buildMatched(input: ScanInputs, shipment?: GIRecord, detail?: GIRecord): MatchedInfo {
  return {
    shipmentNbr: String(pickField(shipment, FIELDS.shipmentNbr) ?? input.shipmentNbr),
    shipmentType: String(pickField(shipment, FIELDS.shipmentType) ?? '') || undefined,
    status: String(pickField(shipment, FIELDS.status) ?? '') || undefined,
    customerName: String(pickField(shipment, FIELDS.customerName) ?? '') || undefined,
    lineNbr: numberOrUndefined(pickField(detail, FIELDS.lineNbr)),
    qty: numberOrUndefined(pickField(detail, FIELDS.qty)),
  };
}

/** Display string used on the result banner. */
export function shipmentDisplay(shipment?: GIRecord): string {
  if (!shipment) return '';
  const parts = [
    String(pickField(shipment, FIELDS.shipmentNbr) ?? ''),
    String(pickField(shipment, FIELDS.shipmentType) ?? ''),
    String(pickField(shipment, FIELDS.status) ?? ''),
    String(pickField(shipment, FIELDS.customerName) ?? ''),
  ].filter(Boolean);
  return parts.join(' · ');
}

function numberOrUndefined(v: unknown): number | undefined {
  const n = Number(v ?? NaN);
  return Number.isFinite(n) ? n : undefined;
}

export { FIELDS };
