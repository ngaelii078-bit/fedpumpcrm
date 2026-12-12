import { strict as assert } from "node:assert";
import { test } from "node:test";
// Node's built-in TypeScript runner requires the extension.
// @ts-expect-error The website tsconfig does not enable importing TS extensions.
import { createRecordClient, CrmRequestError } from "./record-client.ts";

test("save sends the current session and expected version to the guarded RPC", async () => {
  let captured: { url: string; init?: RequestInit } | undefined;
  const mock: typeof fetch = async (url, init) => {
    captured = { url: String(url), init };
    return new Response(JSON.stringify({ record_id: "customer-1", version: 4 }), { status: 200 });
  };
  const client = createRecordClient({ url: "https://example.supabase.co", publishableKey: "public-key", accessToken: async () => "session-token", fetch: mock });
  const result = await client.save("org-1", "customers", "customer-1", { company: "Example" }, 3);
  assert.equal(result.version, 4);
  assert.match(captured!.url, /rpc\/save_crm_record$/);
  assert.equal((captured!.init!.headers as Record<string, string>).Authorization, "Bearer session-token");
  assert.equal(JSON.parse(String(captured!.init!.body)).expected_version, 3);
});

test("a stale write surfaces a conflict without retrying or replacing data", async () => {
  let calls = 0;
  const mock: typeof fetch = async () => { calls++; return new Response(JSON.stringify({ code: "40001" }), { status: 409 }); };
  const client = createRecordClient({ url: "https://example.supabase.co", publishableKey: "public-key", accessToken: async () => "session-token", fetch: mock });
  await assert.rejects(client.save("org-1", "customers", "1", { company: "Example" }, 2), (error: unknown) => error instanceof CrmRequestError && error.conflict);
  assert.equal(calls, 1);
});

test("requests require a session and deletion requires a valid version", async () => {
  let calls = 0;
  const mock: typeof fetch = async () => { calls++; return new Response(null, { status: 204 }); };
  const client = createRecordClient({ url: "https://example.supabase.co", publishableKey: "public-key", accessToken: async () => null, fetch: mock });
  await assert.rejects(client.listPage("org-1", "customers"), (error: unknown) => error instanceof CrmRequestError && error.status === 401);
  assert.throws(() => client.remove("org-1", "customers", "1", 0));
  assert.equal(calls, 0);
});
