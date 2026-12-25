begin;

create table public.historical_transaction_archive (
  id uuid primary key default gen_random_uuid(),
  source_file_hash text not null,
  source_sheet text not null,
  source_row integer not null check (source_row > 1),
  source_key text not null unique,
  source_data jsonb not null,
  source_member_name text,
  activity text,
  source_date_as_entered text,
  search_text text not null default '',
  original_disposition text not null check (original_disposition in (
    'scoreable',
    'duplicate_excluded',
    'former_member_excluded',
    'unapproved_identity_excluded',
    'incomplete_excluded',
    'placeholder_excluded',
    'administrator_review',
    'not_scoreable_roster_status',
    'not_scoreable_approval_status'
  )),
  current_disposition text not null check (current_disposition in (
    'scoreable',
    'duplicate_excluded',
    'former_member_excluded',
    'unapproved_identity_excluded',
    'incomplete_excluded',
    'placeholder_excluded',
    'administrator_review',
    'not_scoreable_roster_status',
    'not_scoreable_approval_status'
  )),
  identity_class text not null check (identity_class in (
    'active',
    'former',
    'unapproved',
    'unresolved'
  )),
  disposition_reason text not null,
  canonical_member_id uuid references public.members (id) on delete set null,
  canonical_member_name text,
  transaction_id uuid references public.point_transactions (id) on delete set null,
  effective_transaction_date date,
  points numeric(10, 2),
  duplicate_of_source_row integer,
  duplicate_of_source_key text references public.historical_transaction_archive (source_key)
    deferrable initially deferred,
  resolution_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (source_file_hash, source_sheet, source_row),
  check (
    current_disposition <> 'scoreable'
    or (
      identity_class = 'active'
      and canonical_member_id is not null
      and effective_transaction_date is not null
      and points is not null
    )
  ),
  check (
    current_disposition <> 'duplicate_excluded'
    or duplicate_of_source_key is not null
  )
);

create index historical_transaction_archive_search_idx
  on public.historical_transaction_archive (source_file_hash, source_sheet, source_row);
create index historical_transaction_archive_review_idx
  on public.historical_transaction_archive (identity_class, current_disposition, source_row);
create index historical_transaction_archive_date_idx
  on public.historical_transaction_archive (effective_transaction_date);

alter table public.historical_transaction_archive enable row level security;

revoke all on public.historical_transaction_archive from public, anon, authenticated;
grant select on public.historical_transaction_archive to authenticated;
grant all on public.historical_transaction_archive to service_role;

create policy "Historical transaction archive readable by admins"
  on public.historical_transaction_archive for select to authenticated
  using (coalesce(public.is_admin(), false));

create or replace function public.sync_historical_transaction_archive_disposition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  canonical_name text;
  canonical_status public.member_status;
  canonical_position text;
  next_disposition text;
begin
  select member.name, member.status, member.org_position
  into canonical_name, canonical_status, canonical_position
  from public.members as member
  where member.id = new.member_id;

  if coalesce(canonical_status::text, '') <> 'active'
    or coalesce(canonical_position, '') not in ('Member', 'Head', 'President', 'Vice President') then
    next_disposition := 'not_scoreable_roster_status';
  elsif new.review_status = 'needs_review'
    or new.member_id is null
    or new.transaction_date is null
    or new.points is null then
    next_disposition := 'administrator_review';
  elsif lower(trim(coalesce(new.approval_status, ''))) <> 'approved' then
    next_disposition := 'not_scoreable_approval_status';
  elsif new.review_status in ('clear', 'resolved') then
    next_disposition := 'scoreable';
  else
    next_disposition := 'administrator_review';
  end if;

  update public.historical_transaction_archive as archive
  set current_disposition = next_disposition,
      canonical_member_id = new.member_id,
      canonical_member_name = canonical_name,
      effective_transaction_date = new.transaction_date,
      points = new.points,
      updated_at = now()
  where archive.transaction_id = new.id
    and archive.identity_class = 'active'
    and archive.current_disposition in (
      'administrator_review',
      'scoreable',
      'not_scoreable_approval_status'
    );

  return new;
end;
$function$;

create or replace function public.sync_historical_member_archive_disposition()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update public.historical_transaction_archive as archive
  set current_disposition = case
        when new.status <> 'active'
          or coalesce(new.org_position, '') not in ('Member', 'Head', 'President', 'Vice President')
          then 'not_scoreable_roster_status'
        when source_transaction.review_status = 'needs_review'
          or source_transaction.member_id is null
          or source_transaction.transaction_date is null
          or source_transaction.points is null
          then 'administrator_review'
        when lower(trim(coalesce(source_transaction.approval_status, ''))) <> 'approved'
          then 'not_scoreable_approval_status'
        when source_transaction.review_status in ('clear', 'resolved')
          then 'scoreable'
        else 'administrator_review'
      end,
      canonical_member_name = new.name,
      updated_at = now()
  from public.point_transactions as source_transaction
  where archive.transaction_id = source_transaction.id
    and archive.canonical_member_id = new.id
    and archive.identity_class = 'active'
    and archive.current_disposition in (
      'administrator_review',
      'scoreable',
      'not_scoreable_approval_status',
      'not_scoreable_roster_status'
    );

  return new;
end;
$function$;

revoke all on function public.sync_historical_transaction_archive_disposition()
  from public, anon, authenticated;
revoke all on function public.sync_historical_member_archive_disposition()
  from public, anon, authenticated;

create trigger sync_historical_transaction_archive_disposition
  after update of member_id, points, transaction_date, approval_status, review_status
  on public.point_transactions
  for each row
  execute function public.sync_historical_transaction_archive_disposition();

create trigger sync_historical_member_archive_disposition
  after update of name, status, org_position
  on public.members
  for each row
  execute function public.sync_historical_member_archive_disposition();

commit;
