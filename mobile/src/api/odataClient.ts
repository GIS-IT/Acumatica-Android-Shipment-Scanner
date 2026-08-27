import {
  GIRecord,
  ODataAuthError,
  ODataHttpError,
  ODataMissingFieldError,
  ODataNetworkError,
} from '../types';
import {
  canonicalEqual,
  findMatchingColumn,
  hasField,
  ODataLookup,
  pickField,
  shipmentCandidates,
} from '../verify/verify';

export { ODataAuthError, ODataNetworkError, ODataHttpError, ODataMissingFieldError } from '../types';

export interface ODataConfig {
  baseUrl: string;
  odataEndpoint: string;
  clientId: string;
  clientSecret: string;
  scope: string;
  username: string;
  password: string;
}

const TIMEOUT_MS = 20000;
const TOKEN_SKEW_MS = 60_000;

function formEncode(data: Record<string, string>): string {
  return Object.entries(data)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');
}

/** Parse an Acumatica OData response into an array of records. */
function extractRows(json: unknown): any[] {
  if (Array.isArray(json)) return json;
  if (json && typeof json === 'object') {
    const j = json as Record<string, any>;
    if (Array.isArray(j.value)) return j.value;
    if (j.d && Array.isArray(j.d)) return j.d;
    if (j.d && Array.isArray(j.d.results)) return j.d.results;
    if (Array.isArray(j.results)) return j.results;
  }
  return [];
}

/**
 * Acumatica OData client for Generic Inquiries, matching the reference
 * acumatica_client.py:
 *
 *  1. OAuth 2.0 Resource Owner Password Credentials flow against
 *     {base}/identity/connect/token  (client_id + secret + username/password)
 *  2. GET {base}{odataEndpoint}?$filter=...&$top=...  with Authorization: Bearer
 *
 * The odataEndpoint is a GI path such as
 *   /t/Graphic%20Information%20Systems/api/odata/gi/zzSO-Shipment
 */
export class AcumaticaODataClient implements ODataLookup {
  private accessToken: string | null = null;
  private refreshToken: string | null = null;
  private expiresAt = 0;

  constructor(private readonly cfg: ODataConfig) {}

  private get tokenUrl(): string {
    return `${this.cfg.baseUrl.replace(/\/+$/, '')}/identity/connect/token`;
  }

  private get giUrl(): string {
    return `${this.cfg.baseUrl.replace(/\/+$/, '')}${this.cfg.odataEndpoint}`;
  }

  private async fetchToken(): Promise<void> {
    const data = {
      grant_type: 'password',
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      username: this.cfg.username,
      password: this.cfg.password,
      scope: this.cfg.scope,
    };
    const res = await this.postToken(data);
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      if (res.status === 401 || body.error === 'invalid_grant' || body.error === 'invalid_client') {
        throw new ODataAuthError(
          'Acumatica login failed — check username, password, client id and client secret',
        );
      }
      throw new ODataHttpError(`OAuth token endpoint returned HTTP ${res.status}`);
    }
    const payload = await res.json();
    if (!payload.access_token) {
      throw new ODataAuthError('Acumatica token response did not include access_token');
    }
    this.accessToken = payload.access_token;
    this.refreshToken = payload.refresh_token ?? this.refreshToken;
    this.expiresAt = Date.now() + Number(payload.expires_in ?? 3600) * 1000;
  }

  private async postToken(data: Record<string, string>): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      return await fetch(this.tokenUrl, {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formEncode(data),
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ODataNetworkError('Acumatica OAuth request timed out');
      }
      throw new ODataNetworkError(`Could not reach Acumatica: ${String(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /** Return a valid access token, fetching/refreshing as needed. */
  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.expiresAt - TOKEN_SKEW_MS) {
      return this.accessToken;
    }
    if (this.refreshToken) {
      try {
        const res = await this.postToken({
          grant_type: 'refresh_token',
          client_id: this.cfg.clientId,
          client_secret: this.cfg.clientSecret,
          refresh_token: this.refreshToken,
        });
        if (res.ok) {
          const payload = await res.json();
          this.accessToken = payload.access_token;
          this.refreshToken = payload.refresh_token ?? this.refreshToken;
          this.expiresAt = Date.now() + Number(payload.expires_in ?? 3600) * 1000;
          return this.accessToken as string;
        }
      } catch {
        // Fall through to a fresh password grant.
        this.refreshToken = null;
      }
    }
await this.fetchToken();
    return this.accessToken as string;
  }

  /** GET the Generic Inquiry with an optional OData $filter / $top. */
  private async requestGI(filterExpr?: string, top?: number): Promise<GIRecord[]> {
    const token = await this.getAccessToken();
    const params: string[] = [];
    if (filterExpr) params.push(`$filter=${encodeURIComponent(filterExpr)}`);
    if (top) params.push(`$top=${top}`);
    const url = this.giUrl + (params.length ? `?${params.join('&')}` : '');

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      });
      if (res.status === 401 || res.status === 403) {
        // Token may have been revoked mid-flight; clear it and try once more.
        if (this.accessToken) {
          this.accessToken = null;
          return this.requestGI(filterExpr, top);
        }
        throw new ODataAuthError('Acumatica rejected the access token');
      }
      if (!res.ok) {
        throw new ODataHttpError(
          `Acumatica returned HTTP ${res.status} for the Generic Inquiry`,
        );
      }
      const text = await res.text();
      return extractRows(JSON.parse(text));
    } catch (err) {
      if (err instanceof ODataAuthError || err instanceof ODataHttpError) throw err;
      if (err instanceof Error && err.name === 'AbortError') {
        throw new ODataNetworkError('Acumatica request timed out');
      }
      throw new ODataNetworkError(`Could not reach Acumatica: ${String(err)}`);
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Find shipment rows whose number matches. Tries every plausible barcode
   * rendering (raw, type-prefix stripped, zero-padded) and merges results.
   */
  async getShipments(nbr: string): Promise<GIRecord[]> {
    const candidates = shipmentCandidates(nbr);
    const seen = new Set<string>();
    const merged: GIRecord[] = [];
    for (const candidate of candidates) {
      const trimmed = candidate.replace(/'/g, "''");
      const rows = await this.requestGI(`ShipmentNbr eq '${trimmed}'`);
      for (const r of rows) {
        const key = JSON.stringify(r);
        if (!seen.has(key)) {
          seen.add(key);
          merged.push(r);
        }
      }
    }
    return merged;
  }

  /**
   * Shipment rows that also match the inventory id. Fetches all rows for the
   * shipment number, then filters by InventoryID client-side. When the GI has
   * no recognized inventory column, falls back to matching by value so
   * differently-named columns still work.
   */
  async getShipmentDetails(
    shipmentNbr: string,
    _shipmentType: string,
    inventoryId: string,
  ): Promise<GIRecord[]> {
    const rows = await this.requestGI(`ShipmentNbr eq '${shipmentNbr.replace(/'/g, "''")}'`);
    if (rows.length === 0) return [];
    const inv = String(inventoryId ?? '').trim();
    const hasInvCol = rows.some(r => hasField(r, INV_FIELDS));
    if (hasInvCol) {
      return rows.filter(r => canonicalEqual(String(pickField(r, INV_FIELDS) ?? ''), inv));
    }
    // No inventory column at all: match by value across each row.
    const matched = rows.filter(r => findMatchingColumn(r, inv) !== null);
    if (matched.length > 0) return matched;
    // If nothing matches by value we still need to tell "not on shipment" from
    // "column missing" — report missing so the admin can add the column.
    throw new ODataMissingFieldError('InventoryID');
  }

  /** Quick connectivity check for the Config screen (token + one GI row). */
  async testConnection(): Promise<void> {
    await this.requestGI(undefined, 1);
  }
}

const INV_FIELDS = ['InventoryID', 'Inventory', 'ItemID', 'StockItemID', 'StockItem', 'InventoryItem'];

export function describeAcumaticaError(err: unknown): string {
  if (err instanceof ODataAuthError) return err.message;
  if (err instanceof ODataMissingFieldError) return err.message;
  if (err instanceof ODataHttpError) {
    if (err.message.includes('404')) {
      return 'HTTP 404 — the OData endpoint was not found. Check the OData endpoint path (e.g. /t/{Tenant}/api/odata/gi/{GI_Name})';
    }
    return err.message;
  }
  if (err instanceof ODataNetworkError) return err.message;
  return `Unexpected error: ${String(err)}`;
}