/**
 * Atomic record writes for a future live CRM store. This is not connected to the
 * demo reducer: callers must wait for confirmation before updating the UI.
 */
// @ts-expect-error Node's built-in TypeScript runner requires the extension.
import { CrmRequestError, type Collection, type CrmRecord, type RecordData } from "./record-client.ts";

type Save = { action: "save"; collection: Collection; record_id: string; data: RecordData; expected_version: number | null };
type Delete = { action: "delete"; collection: Collection; record_id: string; expected_version: number };
export type RecordOperation = Save | Delete;

type Options = {
  url: string;
  publishableKey: string;
  accessToken: () => Promise<string | null>;
  fetch?: typeof fetch;
};

/**
 * Each operation includes the version last read. A null save version creates a
 * record. The server transaction rejects the entire batch on a stale version.
 * Never retry a conflict automatically: reload and ask the user to resolve it.
 */
export function createTransactionClient(options: Options) {
  const base = new URL(options.url);
  if (base.protocol !== "https:" && !(base.protocol === "http:" && (base.hostname === "localhost" || base.hostname === "127.0.0.1"))) {
    throw new Error("The Supabase URL must use HTTPS.");
  }
  const fetcher = options.fetch ?? fetch;

  return {
    async commit(organizationId: string, operations: RecordOperation[]): Promise<CrmRecord[]> {
      if (!organizationId || operations.length < 1 || operations.length > 100) throw new Error("A company and 1 to 100 operations are required.");
      const keys = new Set<string>();
      for (const operation of operations) {
        if (!operation.record_id || operation.record_id.length > 128) throw new Error("Invalid record ID.");
        const key = JSON.stringify([operation.collection, operation.record_id]);
        if (keys.has(key)) throw new Error("A record may appear only once per transaction.");
        keys.add(key);
        if (operation.expected_version !== null && (!Number.isSafeInteger(operation.expected_version) || operation.expected_version < 1)) {
          throw new Error("A positive record version is required.");
        }
        if (operation.action === "delete" && operation.expected_version === null) throw new Error("A deletion requires a record version.");
      }
      const token = await options.accessToken();
      if (!token) throw new CrmRequestError("Sign in before accessing CRM records.", 401);
      const response = await fetcher(new URL("/rest/v1/rpc/apply_crm_batch", base), {
        method: "POST",
        headers: { apikey: options.publishableKey, Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ target_org: organizationId, operations }),
        cache: "no-store",
      });
      if (!response.ok) {
        let code: string | undefined;
        try { code = (await response.json() as { code?: string }).code; } catch { /* provider returned no JSON */ }
        throw new CrmRequestError(code === "40001" ? "A record changed. Reload before saving again." : "The CRM transaction failed.", response.status, code);
      }
      const result: unknown = await response.json();
      const expectedSaves = operations.filter((operation) => operation.action === "save");
      if (!Array.isArray(result) || result.length !== expectedSaves.length || expectedSaves.some((operation) =>
        !result.some((item: unknown) => {
          if (typeof item !== "object" || item === null) return false;
          const record = item as Partial<CrmRecord>;
          return record.organization_id === organizationId && record.collection === operation.collection &&
            record.record_id === operation.record_id && Number.isSafeInteger(record.version) && (record.version ?? 0) > 0;
        })
      )) throw new Error("The CRM did not confirm the transaction. Reload and check the records before trying again.");
      return result as CrmRecord[];
    },
  };
}
