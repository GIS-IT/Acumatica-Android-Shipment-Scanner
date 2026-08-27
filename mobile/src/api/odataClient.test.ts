import { AcumaticaODataClient } from './odataClient';
import { ODataMissingFieldError } from '../types';

const cfg = {
  baseUrl: 'https://acumatica.example.com',
  odataEndpoint: '/t/Graphic%20Information%20Systems/api/odata/gi/zzSO-Shipment',
  clientId: 'client',
  clientSecret: 'secret',
  scope: 'api offline_access',
  username: 'user',
  password: 'pass',
};

function mockFetchSequence(responses: Array<{ ok?: boolean; status?: number; body: unknown }>) {
  const original = globalThis.fetch;
  let i = 0;
  (globalThis as any).fetch = jest.fn(async () => {
    const r = responses[Math.min(i++, responses.length - 1)];
    return {
      ok: r.ok ?? r.status == null ? true : r.status < 400,
      status: r.status ?? 200,
      json: async () => r.body,
      text: async () => JSON.stringify(r.body),
    };
  });
  return () => {
    (globalThis as any).fetch = original;
  };
}

describe('AcumaticaODataClient', () => {
  afterEach(() => jest.restoreAllMocks());

  it('obtains a token then reads the GI', async () => {
    const restore = mockFetchSequence([
      { body: { access_token: 'tok-1', expires_in: 3600 } },
      { body: { value: [{ ShipmentNbr: '000672', Status: 'Open' }] } },
    ]);
    const client = new AcumaticaODataClient(cfg);
    const rows = await client.getShipments('000672');
    expect(rows.length).toBe(1);
    expect(rows[0].ShipmentNbr).toBe('000672');
    restore();
  });

  it('matches inventory by value when the GI uses a differently-named column', async () => {
    const restore = mockFetchSequence([
      { body: { access_token: 'tok-1', expires_in: 3600 } },
      {
        body: {
          value: [
            { ShipmentNbr: '000672', Item: 'PAC40225', QtyShipped: 3, Loc: 'R2-135A' },
            { ShipmentNbr: '000672', Item: 'OTHER', QtyShipped: 1, Loc: 'WH1' },
          ],
        },
      },
    ]);
    const client = new AcumaticaODataClient(cfg);
    const got = await client.getShipmentDetails('000672', 'S', 'PAC40225');
    expect(got.length).toBe(1);
    expect(got[0].Item).toBe('PAC40225');
    restore();
  });

  it('throws ODataMissingFieldError when no inventory column exists and nothing matches', async () => {
    const restore = mockFetchSequence([
      { body: { access_token: 'tok-1', expires_in: 3600 } },
      { body: { value: [{ ShipmentNbr: '000672', TrackingNumber: '1Z999' }] } },
    ]);
    const client = new AcumaticaODataClient(cfg);
    await expect(client.getShipmentDetails('000672', 'S', 'PAC40225')).rejects.toBeInstanceOf(
      ODataMissingFieldError,
    );
    restore();
  });

  it('refetches once when the token is rejected mid-flight', async () => {
    const restore = mockFetchSequence([
      { body: { access_token: 'tok-1', expires_in: 3600 } },
      { status: 401, ok: false, body: { error: 'unauthorized' } },
      { body: { access_token: 'tok-2', expires_in: 3600 } },
      { body: { value: [{ ShipmentNbr: '000672' }] } },
    ]);
    const client = new AcumaticaODataClient(cfg);
    const rows = await client.getShipments('000672');
    expect(rows.length).toBe(1);
    restore();
  });
});
