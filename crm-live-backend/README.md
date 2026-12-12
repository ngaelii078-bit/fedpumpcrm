# LexBridge CRM: database foundation

This folder is a preparation for a live CRM, not a connected application. The existing CRM demo still uses browser-local sample data. Do not enter real customer information into the demo or deploy it as a live CRM.

The migration adds organization membership, authenticated row-level reads, and per-record compare-and-swap writes for a Supabase Postgres project. It contains no sample records, user accounts, API keys or passwords. `admin` and `member` currently have the same record permissions; neither role can add members through the application.

## Provisioning, when an owner and hosting account are available

1. Create a dedicated Supabase project owned by the company and select an appropriate region. Configure the company-controlled authentication URL and approved redirect URLs. Use HTTPS for any deployed environment.
2. Configure email authentication, disable anonymous sign-ins and self-service account creation, and invite approved staff through the Supabase Dashboard. Treat invitations and member management as administrator operations. Confirm the invitation and password-recovery flows work with the configured email service and redirect URLs before onboarding staff.
3. Apply `migrations/001_crm_foundation.sql` followed by `migrations/002_website_enquiries.sql` using the project's migration process. Verify that the `private` schema is not listed among the API-exposed schemas. Do not expose a service-role or secret key to the browser.
4. Using a trusted SQL editor, create a company organization, then add each approved Auth user's UUID to `public.crm_memberships`. The SQL below is illustrative: replace the UUID with the actual invited user ID, and only run it for intended users. Membership can be removed by a trusted administrator to revoke CRM access.

   ```sql
   insert into public.crm_organizations (name)
     values ('LexBridge Group') returning id;

   insert into public.crm_memberships (organization_id, user_id, role)
     values ('<organization UUID>', '<invited Auth user UUID>', 'admin');
   ```

5. Connect the application to Supabase Auth with its publishable project key and cookie-based session handling. Verify the user's identity server-side, then query their membership to select the company. Use RLS for every data request. The publishable key is not a substitute for RLS; service-role keys bypass RLS and must remain server-side.
6. Integrate the existing CRM screens with individual record reads and writes. Use new UUID record IDs, remove demo reset and simulated messages, handle empty data, display save failures, and require an explicit resolution if a record changes elsewhere. Model multi-record operations as server-side transactions before using them for actual business workflows.
7. Enable appropriate backups, recovery procedures and access monitoring. Test restores and verify authenticated, unauthenticated and cross-company access in a non-production project before storing real data.

## Record API

An authenticated company member can select rows from `public.crm_records` for their organization. RLS prevents other users from reading those rows. Direct insert, update and delete grants are intentionally absent. Store one independently edited customer, deal or other entity per record; the migration constrains the supported collection names.

Create via `save_crm_record(target_org, target_collection, target_id, new_data, expected_version => null)`. The function returns the new row with `version = 1`. For an update, pass the version last read; an atomic update increments it and returns the row. `delete_crm_record` similarly requires the last-read version. A stale version, missing record or duplicate create raises SQLSTATE `40001`, so the caller must reload and ask the user to resolve the conflict. Never automatically overwrite another user's work.

Record IDs are opaque strings and new clients should generate UUIDs. Values are JSON objects limited to 256 KiB. The database does not yet validate business fields, enforce cross-record relationships, provide full audit history, or execute multi-record transactions. These must be designed and tested alongside the UI before deployment.

## Remaining integration and checks

- The migrations have not been applied to a Supabase project or tested against a running database in this workspace.
- Implement and test the sign-in, invitation, password recovery, sign-out and session refresh flows; no auth flow is included here.
- Replace the current localStorage reducer and demo identity, preserving separate user edits and dealing with network failures and conflicts. Do not upload the entire browser snapshot over other users' changes.
- Verify no anonymous access; member access to only their organization; denied direct writes and membership changes; successful versioned create/update/delete; and rejected stale writes, including simultaneous edits. Test revoked membership and session expiration.
- Website enquiry intake has been prepared: the website's server-side route may call the service-role-only `submit_website_enquiry` RPC, and company members can read their own organization's `crm_website_enquiries` rows. Configure `CRM_SUPABASE_URL`, `CRM_SUPABASE_SERVICE_ROLE_KEY`, and `CRM_ORGANIZATION_ID` as server-only website environment variables. The service-role key must never be shipped to a browser or committed to source control. With all three variables absent, the website keeps its email-only behavior. The live CRM inbox still needs to read and display these entries, and the integrated path needs end-to-end testing. Before launch, replace the website's per-instance rate limiter with a shared abuse-control mechanism and verify retry and failure handling.
- Configure an application deployment and real company users only after the above work is complete and tested. Database credentials and company-specific information must come from the project owner.

References: [Supabase Auth users and invitations](https://supabase.com/docs/guides/auth/users), [server-side Auth](https://supabase.com/docs/guides/auth/server-side), and [row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security).
