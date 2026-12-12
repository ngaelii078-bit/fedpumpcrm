-- Run after 001. Website submissions enter a separate inbox without granting
-- anonymous users direct database access. Only company members may read it.
begin;

create table public.crm_website_enquiries (
  id uuid primary key,
  organization_id uuid not null references public.crm_organizations(id) on delete cascade,
  kind text not null check (kind in ('session', 'assessment', 'quote')),
  name text not null check (length(trim(name)) between 2 and 80),
  company text not null check (length(trim(company)) between 2 and 120),
  email text not null check (length(email) between 3 and 160),
  phone text not null check (length(phone) between 9 and 19),
  services text[] not null check (cardinality(services) <= 32),
  message text not null check (length(message) <= 2000),
  created_at timestamptz not null default now()
);
create index crm_website_enquiries_org_created_idx on public.crm_website_enquiries (organization_id, created_at desc);
alter table public.crm_website_enquiries enable row level security;
revoke all on public.crm_website_enquiries from public, anon, authenticated;
grant select on public.crm_website_enquiries to authenticated;
create policy crm_website_enquiries_member_read on public.crm_website_enquiries
  for select to authenticated using ((select private.is_crm_member(organization_id)));

-- A caller-generated UUID makes retries safe. Reusing it for different input
-- is rejected rather than overwriting or silently accepting another enquiry.
create function public.submit_website_enquiry(
  target_org uuid, enquiry_id uuid, submitted_kind text, submitted_name text,
  submitted_company text, submitted_email text, submitted_phone text,
  submitted_services text[], submitted_message text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare saved public.crm_website_enquiries;
begin
  insert into public.crm_website_enquiries
    (id, organization_id, kind, name, company, email, phone, services, message)
  values
    (enquiry_id, target_org, submitted_kind, submitted_name, submitted_company,
     submitted_email, submitted_phone, submitted_services, submitted_message)
  on conflict (id) do nothing returning * into saved;
  if saved.id is null then
    select * into saved from public.crm_website_enquiries where id = enquiry_id;
    if saved.id is null or saved.organization_id is distinct from target_org
      or saved.kind is distinct from submitted_kind or saved.name is distinct from submitted_name
      or saved.company is distinct from submitted_company or saved.email is distinct from submitted_email
      or saved.phone is distinct from submitted_phone or saved.services is distinct from submitted_services
      or saved.message is distinct from submitted_message then
      raise exception 'Enquiry id already used for different content' using errcode = '23505';
    end if;
  end if;
  return saved.id;
end;
$$;
revoke all on function public.submit_website_enquiry(uuid, uuid, text, text, text, text, text, text, text[], text) from public, anon, authenticated;
grant execute on function public.submit_website_enquiry(uuid, uuid, text, text, text, text, text, text, text[], text) to service_role;
commit;
