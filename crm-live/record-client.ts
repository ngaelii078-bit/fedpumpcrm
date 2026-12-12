/** Versioned record access for the CRM foundation. This is not wired to the demo UI. */
export type Collection = "customers" | "deals" | "jobs" | "events" | "activity" | "inbox" | "prospects" | "campaigns" | "replies";
export type RecordData = { [key: string]: unknown };
export type CrmRecord<T extends RecordData = RecordData> = {
  organization_id: string;
  collection: Collection;
  record_id: string;
  data: T;
  version: number;
  created_at: string;
  updated_at: string;
  updated_by: string;
};

export class CrmRequestError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message);
    this.name = "CrmRequestError";
  }
  get conflict() { return this.code === "40001"; }
}

type Options = {
  /** Supabase project URL; never put a service-role key in browser code. */
  url: string;
  publishableKey: string;
  /** Read the current user session token on every request, including after refresh. */
  accessToken: () => Promise<string | null>;
  fetch?: typeof fetch;
};

export function createRecordClient(options: Options) {
  const base = new URL(options.url);
  if (base.protocol !== "https:" && base.hostname !== "localhost" && base.hostname !== "127.0.0.1") {
    throw new Error("The Supabase URL must use HTTPS.");
  }
  const fetcher = options.fetch ?? fetch;

  async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = await options.accessToken();
    if (!token) throw new CrmRequestError("Sign in before accessing CRM records.", 401);
    const response = await fetcher(new URL(`/rest/v1/${path}`, base), {
      ...init,
      headers: { apikey: options.publishableKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...init.headers },
      cache: "no-store",
    });
    if (!response.ok) {
      let code: string | undefined;
      try { code = (await response.json() as { code?: string }).code; } catch { /* no structured error */ }
      throw new CrmRequestError(code === "40001" ? "This record changed. Reload it before saving again." : "The CRM request failed.", response.status, code);
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  function validateVersion(version: number) {
    if (!Number.isSafeInteger(version) || version < 1) throw new Error("A positive, safely represented record version is required.");
  }

  return {
    /** Explicit pages: callers must fetch more while a page has `limit` results. */
    listPage<T extends RecordData>(organizationId: string, collection: Collection, offset = 0, limit = 100): Promise<CrmRecord<T>[]> {
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 500) throw new Error("Invalid page bounds.");
      const params = new URLSearchParams({ select: "*", organization_id: `eq.${organizationId}`, collection: `eq.${collection}`, order: "record_id.asc", offset: String(offset), limit: String(limit) });
      return request(`crm_records?${params}`);
    },
    save<T extends RecordData>(organizationId: string, collection: Collection, id: string, data: T, expectedVersion: number | null): Promise<CrmRecord<T>> {
      if (expectedVersion !== null) validateVersion(expectedVersion);
      return request("rpc/save_crm_record", { method: "POST", body: JSON.stringify({ target_org: organizationId, target_collection: collection, target_id: id, new_data: data, expected_version: expectedVersion }) });
    },
    remove(organizationId: string, collection: Collection, id: string, expectedVersion: number): Promise<void> {
      validateVersion(expectedVersion);
      return request("rpc/delete_crm_record", { method: "POST", body: JSON.stringify({ target_org: organizationId, target_collection: collection, target_id: id, expected_version: expectedVersion }) });
    },
  };
}
