import {
  buildMatched,
  canonicalEqual,
  ODataAuthError,
  ODataLookup,
  ODataMissingFieldError,
  pickField,
  shipmentCandidates,
  verifyScan,
} from './verify';
import { GIRecord, ScanInputs } from '../types';

function makeLookup(shipments: GIRecord[], lines: GIRecord[]): ODataLookup {
  return {
    getShipments: async nbr =>
      shipments.filter(s => {
        const val = String(pickField(s, ['ShipmentNbr']) ?? '').toUpperCase();
        return (
          val === String(nbr).toUpperCase() ||
          val === nbr.replace(/^0+/, '') ||
          val === '0'.repeat(6 - String(nbr).length) + String(nbr)
        );
      }),
    getShipmentDetails: async (nbr, _type, inv) =>
      lines.filter(
        l =>
          String(pickField(l, ['ShipmentNbr']) ?? '').toUpperCase() === String(nbr).toUpperCase() &&
          String(pickField(l, ['InventoryID']) ?? '').toUpperCase() === String(inv).toUpperCase(),
      ),
  };
}

const baseShipment: GIRecord = {
  ShipmentNbr: '000672',
  ShipmentType: 'S',
  Status: 'Open',
  LocationID: 'MAIN',
  CustomerName: 'Test Customer',
};
const baseDetail: GIRecord = {
  ShipmentNbr: '000672',
  ShipmentType: 'S',
  LineNbr: 1,
  InventoryID: 'A-100',
  LocationID: 'MAIN',
  QtyShipped: 5,
};

const baseInput: ScanInputs = { shipmentNbr: '000672', locationId: 'MAIN', inventoryId: 'A-100' };

function omit<T extends Record<string, unknown>>(rec: T, key: string): T {
  const copy = { ...rec };
  delete copy[key];
  return copy;
}

describe('canonicalEqual', () => {
  it('handles case and whitespace', () => {
    expect(canonicalEqual(' main ', 'MAIN')).toBe(true);
    expect(canonicalEqual('wh1', 'WH-1')).toBe(false);
  });
  it('ignores leading zeros for numeric codes', () => {
    expect(canonicalEqual('000672', '672')).toBe(true);
    expect(canonicalEqual('0120', '120')).toBe(true);
  });
});

describe('shipmentCandidates', () => {
  it('expands numeric, prefixed and padded forms', () => {
    expect(shipmentCandidates('S672')).toEqual(expect.arrayContaining(['S672', '672', '000672']));
    expect(shipmentCandidates('000672')).toContain('000672');
  });
});

describe('pickField', () => {
  it('is case-insensitive and unwraps {"value": ...}', () => {
    expect(pickField({ shipMENTnbr: { value: '000672' } }, ['ShipmentNbr'])).toBe('000672');
    expect(pickField({ Status: 'Open' }, ['status'])).toBe('Open');
  });
});

describe('verifyScan', () => {
  it('passes a matching shipment, location and inventory', async () => {
    const out = await verifyScan(baseInput, makeLookup([baseShipment], [baseDetail]));
    expect(out.status).toBe('success');
    expect(buildMatched(baseInput, out.shipment, out.detail).lineNbr).toBe(1);
  });

  it('works when fields arrive as Acumatica {"value": ...} wrappers', async () => {
    const wrap = (r: GIRecord) =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v === null ? v : { value: v }]));
    const out = await verifyScan(
      baseInput,
      makeLookup([wrap(baseShipment)], [wrap(baseDetail)]),
    );
    expect(out.status).toBe('success');
  });

  it('fails when the shipment does not exist', async () => {
    const out = await verifyScan(baseInput, makeLookup([], []));
    expect(out.status).toBe('shipment_not_found');
    expect(out.reason).toContain('not found');
  });

it('fails when the shipment is completed', async () => {
    const out = await verifyScan(
      baseInput,
      makeLookup([{ ...baseShipment, Status: 'Completed' }], [baseDetail]),
    );
    expect(out.status).toBe('shipment_not_open');
    expect(out.reason).toContain('Completed');
  });

  it('accepts a Confirmed shipment (active Acumatica status)', async () => {
    const out = await verifyScan(
      baseInput,
      makeLookup([{ ...baseShipment, Status: 'Confirmed' }], [baseDetail]),
    );
    expect(out.status).toBe('success');
  });

  it('accepts a Released shipment', async () => {
    const out = await verifyScan(
      baseInput,
      makeLookup([{ ...baseShipment, Status: 'Released' }], [baseDetail]),
    );
    expect(out.status).toBe('success');
  });

  it('rejects a Cancelled shipment', async () => {
    const out = await verifyScan(
      baseInput,
      makeLookup([{ ...baseShipment, Status: 'Cancelled' }], [baseDetail]),
    );
    expect(out.status).toBe('shipment_not_open');
  });

it('prefers an active line over a closed one when several share a number', async () => {
    const out = await verifyScan(
      baseInput,
      makeLookup(
        [{ ...baseShipment, ShipmentNbr: '000672', Status: 'Completed' }, baseShipment],
        [baseDetail],
      ),
    );
    expect(out.status).toBe('success');
    expect(buildMatched(baseInput, out.shipment, out.detail).shipmentType).toBe('S');
  });

  it('treats a missing Status column as open', async () => {
    const noStatus = omit(baseShipment, 'Status');
    const out = await verifyScan(baseInput, makeLookup([noStatus], [baseDetail]));
    expect(out.status).toBe('success');
  });

  it('fails with gi_missing_field when LocationID column is absent', async () => {
    const noLocation = omit(baseShipment, 'LocationID');
    const out = await verifyScan(baseInput, makeLookup([noLocation], [baseDetail]));
    expect(out.status).toBe('gi_missing_field');
    expect(out.reason).toContain('LocationID');
    expect(out.reason).toContain('Columns currently in the inquiry');
  });

  it('matches the location stored in a differently-named column by value', async () => {
    const row = {
      ShipmentNbr: '000672',
      ShipmentType: 'S',
      Status: 'Open',
      PickLoc: 'R2-135A',
    };
    const detail = omit(baseDetail, 'LocationID');
    const out = await verifyScan(
      { shipmentNbr: '000672', locationId: 'R2-135A', inventoryId: 'A-100' },
      makeLookup([row], [detail]),
    );
    expect(out.status).toBe('success');
    expect(out.checks.some(c => c.includes('PickLoc'))).toBe(true);
  });

  it('trusts a recognized location column over a value match (no silent fallback)', async () => {
    const row = { ...baseShipment, LocationID: 'WH1', PickLoc: 'R2-135A' };
    const out = await verifyScan(
      { ...baseInput, locationId: 'R2-135A' },
      makeLookup([row], [baseDetail]),
    );
    expect(out.status).toBe('location_mismatch');
    expect(out.reason).toContain('WH1');
  });

  it('validates a line-level GI where each row is a shipment line', async () => {
    // zzSO-ShipmentLines style: multiple rows per shipment, one per line.
    const lineRows = [
      { ...baseShipment, InventoryID: 'A-200', LocationID: 'WH2' },
      { ...baseDetail, LocationID: 'R2-135A' },
    ];
    const out = await verifyScan(
      { shipmentNbr: '000672', locationId: 'R2-135A', inventoryId: 'A-100' },
      makeLookup(lineRows, lineRows),
    );
    expect(out.status).toBe('success');
    expect(buildMatched(baseInput, out.shipment, out.detail).lineNbr).toBe(1);
  });

  it('rejects when the scanned inventory line is at a different location in a line-level GI', async () => {
    const out = await verifyScan(
      { shipmentNbr: '000672', locationId: 'R2-135A', inventoryId: 'A-100' },
      makeLookup(
        [{ ...baseDetail, LocationID: 'WH2' }],
        [{ ...baseDetail, LocationID: 'WH2' }],
      ),
    );
    expect(out.status).toBe('location_mismatch');
    expect(out.reason).toContain('WH2');
  });

  it('fails on location mismatch and explains the actual location', async () => {
    const out = await verifyScan(
      { ...baseInput, locationId: 'WH1' },
      makeLookup([baseShipment], [baseDetail]),
    );
    expect(out.status).toBe('location_mismatch');
    expect(out.reason).toContain('MAIN');
    expect(out.reason).toContain('WH1');
  });

  it('matches location ignoring leading zeros/case', async () => {
    const out = await verifyScan(
      { ...baseInput, locationId: 'main' },
      makeLookup([{ ...baseShipment, LocationID: 'Main' }], [{ ...baseDetail, LocationID: 'Main' }]),
    );
    expect(out.status).toBe('success');
  });

  it('fails when the inventory id is not on the shipment', async () => {
    const out = await verifyScan(
      { ...baseInput, inventoryId: 'NOPE' },
      makeLookup([baseShipment], [baseDetail]),
    );
    expect(out.status).toBe('inventory_not_on_shipment');
    expect(out.reason).toContain('NOPE');
  });

it('fails with gi_missing_field when InventoryID column is absent from lines', async () => {
    const bad: ODataLookup = {
      getShipments: async () => [baseShipment],
      getShipmentDetails: async () => {
        throw new ODataMissingFieldError('InventoryID');
      },
    };
    const out = await verifyScan(baseInput, bad);
    expect(out.status).toBe('gi_missing_field');
    expect(out.reason).toContain('InventoryID');
  });

  it('fails when the inventory is on the shipment but at another location', async () => {
    const out = await verifyScan(
      baseInput,
      makeLookup([baseShipment], [{ ...baseDetail, LocationID: 'WAREHOUSE-2' }]),
    );
    expect(out.status).toBe('inventory_not_at_location');
  });

  it('fails when the line has no open quantity', async () => {
    const out = await verifyScan(
      baseInput,
      makeLookup([baseShipment], [{ ...baseDetail, QtyShipped: 0 }]),
    );
    expect(out.status).toBe('no_open_quantity');
  });

it('passes when the inquiry has no quantity column (check skipped)', async () => {
    const noQty = omit(baseDetail, 'QtyShipped');
    const lookup: ODataLookup = {
      getShipments: async () => [baseShipment],
      getShipmentDetails: async () => [noQty],
    };
    const out = await verifyScan(baseInput, lookup);
    expect(out.status).toBe('success');
    expect(out.checks.some(c => c.includes('skipping open-quantity'))).toBe(true);
  });

  it('maps auth failures to auth_error', async () => {
    const bad: ODataLookup = {
      getShipments: async () => {
        throw new ODataAuthError('nope');
      },
      getShipmentDetails: async () => [],
    };
    const out = await verifyScan(baseInput, bad);
    expect(out.status).toBe('auth_error');
  });

it('picks an Open shipment when several types share a number', async () => {
    const closed = { ...baseShipment, ShipmentType: 'SS', Status: 'Completed' };
    const out = await verifyScan(baseInput, makeLookup([closed, baseShipment], [baseDetail]));
    expect(out.status).toBe('success');
    expect(buildMatched(baseInput, out.shipment, out.detail).shipmentType).toBe('S');
  });

  it('records checks and duration', async () => {
    const out = await verifyScan(baseInput, makeLookup([baseShipment], [baseDetail]));
    expect(out.checks.length).toBeGreaterThan(2);
    expect(out.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('rejects an incomplete scan', async () => {
    const out = await verifyScan(
      { shipmentNbr: '', locationId: 'MAIN', inventoryId: 'A-100' },
      makeLookup([baseShipment], [baseDetail]),
    );
    expect(out.status).toBe('shipment_not_found');
  });
});
