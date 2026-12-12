import { strict as assert } from "node:assert";
import { test } from "node:test";
// @ts-expect-error Node's built-in TypeScript runner requires the extension.
import { createTransactionClient } from "./record-transaction.ts";
// @ts-expect-error Node's built-in TypeScript runner requires the extension.
import { CrmRequestError } from "./record-client.ts";

test("related record changes go together to the atomic server transaction", async () => {
  let calls = 0;
  let body: unknown;
  let authorization = "";
  const fetchMock: typeof fetch = async (_url, init) => {
    calls++;
    body = JSON.parse(String(init?.body));
    authorization = (init?.headers as Record<string, string>).Authorization;
    return Response.json([{ organization_id: "company", collection: "customers", record_id: "customer", version: 2 }, { organization_id: "company", collection: "activity", record_id: "activity", version: 1 }]);
  };
  const client = createTransactionClient({ url: "https://example.supabase.co", publishableKey: "public", accessToken: async () => "token", fetch: fetchMock });
  const result = await client.commit("company", [
    { action: "save", collection: "customers", record_id: "customer", expected_version: 1, data: { company: "Example" } },
    { action: "save", collection: "activity", record_id: "activity", expected_version: null, data: { text: "Updated customer" } },
  ]);
  assert.equal(calls, 1);
  assert.equal(authorization, "Bearer token");
  assert.equal((body as { operations: unknown[] }).operations.length, 2);
  assert.equal(result[0].version, 2);
});

test("a conflicting batch is surfaced without automatic retry", async () => {
  let calls = 0;
  const fetchMock: typeof fetch = async () => { calls++; return Response.json({ code: "40001" }, { status: 409 }); };
  const client = createTransactionClient({ url: "https://example.supabase.co", publishableKey: "public", accessToken: async () => "token", fetch: fetchMock });
  await assert.rejects(client.commit("company", [{ action: "delete", collection: "customers", record_id: "c1", expected_version: 1 }]), (error: unknown) => error instanceof CrmRequestError && error.conflict);
  assert.equal(calls, 1);
});

test("duplicate targets and missing sessions do not reach the server", async () => {
  let calls = 0;
  const fetchMock: typeof fetch = async () => { calls++; return Response.json([]); };
  const client = createTransactionClient({ url: "https://example.supabase.co", publishableKey: "public", accessToken: async () => null, fetch: fetchMock });
  const op = { action: "save" as const, collection: "customers" as const, record_id: "c1", expected_version: null, data: { company: "Example" } };
  await assert.rejects(client.commit("company", [op, op]), /only once/);
  await assert.rejects(client.commit("company", [op]), (error: unknown) => error instanceof CrmRequestError && error.status === 401);
  assert.equal(calls, 0);
});
