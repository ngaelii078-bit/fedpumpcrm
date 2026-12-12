-- Foundation for a private, multi-user LexBridge CRM in Supabase.
-- Run as the project owner through a migration, never as an application user.
-- This migration does not create users, organizations, sample data, or secrets.

begin;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table public.crm_organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 200),
  created_at timestamptz not null default now()
);

create table public.crm_memberships (
  organization_id uuid not null references public.crm_organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);
create index crm_memberships_user_id_idx on public.crm_memberships(user_id);

-- Membership is assigned only by a trusted administrator, not by the user.
-- The function is deliberately outside an API-exposed schema and its search
-- path is fixed. It returns only a boolean and avoids recursive RLS policies.
create function private.is_crm_member(target_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and exists (
    select 1 from public.crm_memberships m
    where m.organization_id = target_org and m.user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_crm_member(uuid) from public;
grant execute on function private.is_crm_member(uuid) to authenticated;

-- A record is independent: updating one customer must not overwrite another.
-- IDs are opaque text for compatibility with the UI; new clients should use UUIDs.
create table public.crm_records (
  organization_id uuid not null references public.crm_organizations(id) on delete cascade,
  collection text not null check (collection in ('customers', 'deals', 'jobs', 'events', 'activity', 'inbox', 'prospects', 'campaigns', 'replies')),
  record_id text not null check (length(record_id) between 1 and 128),
  data jsonb not null check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 262144),
  version bigint not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid not null references auth.users(id),
  primary key (organization_id, collection, record_id)
);

alter table public.crm_organizations enable row level security;
alter table public.crm_memberships enable row level security;
alter table public.crm_records enable row level security;

create policy crm_organization_read on public.crm_organizations
  for select to authenticated using ((select private.is_crm_member(id)));
create policy crm_membership_read_own on public.crm_memberships
  for select to authenticated using (user_id = (select auth.uid()));
create policy crm_record_read on public.crm_records
  for select to authenticated using ((select private.is_crm_member(organization_id)));

revoke all on public.crm_organizations, public.crm_memberships, public.crm_records from public, anon, authenticated;
grant select on public.crm_organizations, public.crm_memberships, public.crm_records to authenticated;

-- Compare-and-swap prevents a stale client silently overwriting another user.
-- expected_version = null creates a new record; updates require the version read.
-- A conflict raises SQLSTATE 40001 and clients must reload and resolve it.
create function public.save_crm_record(
  target_org uuid, target_collection text, target_id text,
  new_data jsonb, expected_version bigint default null
)
returns public.crm_records
language plpgsql security definer
set search_path = ''
as $$
declare result public.crm_records;
begin
  if (select auth.uid()) is null or not private.is_crm_member(target_org) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if target_org is null or target_collection is null or target_id is null or new_data is null then
    raise exception 'Missing record fields' using errcode = '22023';
  end if;
  if expected_version is null then
    insert into public.crm_records (organization_id, collection, record_id, data, updated_by)
      values (target_org, target_collection, target_id, new_data, (select auth.uid()))
      on conflict (organization_id, collection, record_id) do nothing
      returning * into result;
  else
    if expected_version < 1 then
      raise exception 'Invalid record version' using errcode = '22023';
    end if;
    update public.crm_records set data = new_data, version = version + 1,
      updated_at = now(), updated_by = (select auth.uid())
      where organization_id = target_org and collection = target_collection
        and record_id = target_id and version = expected_version
      returning * into result;
  end if;
  if result.organization_id is null then
    raise exception 'Record changed or no longer exists' using errcode = '40001';
  end if;
  return result;
end;
$$;
revoke all on function public.save_crm_record(uuid, text, text, jsonb, bigint) from public, anon;
grant execute on function public.save_crm_record(uuid, text, text, jsonb, bigint) to authenticated;

create function public.delete_crm_record(
  target_org uuid, target_collection text, target_id text, expected_version bigint
)
returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null or not private.is_crm_member(target_org) then
    raise exception 'Not authorized' using errcode = '42501';
  end if;
  if expected_version is null or expected_version < 1 then
    raise exception 'Invalid record version' using errcode = '22023';
  end if;
  delete from public.crm_records where organization_id = target_org
    and collection = target_collection and record_id = target_id and version = expected_version;
  if not found then
    raise exception 'Record changed or no longer exists' using errcode = '40001';
  end if;
end;
$$;
revoke all on function public.delete_crm_record(uuid, text, text, bigint) from public, anon;
grant execute on function public.delete_crm_record(uuid, text, text, bigint) to authenticated;

commit;
