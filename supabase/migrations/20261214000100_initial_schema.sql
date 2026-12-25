create extension if not exists pgcrypto;

create type public.app_role as enum ('admin', 'manager', 'member');
create type public.member_status as enum ('active', 'inactive', 'needs_review');
create type public.review_status as enum ('clear', 'needs_review', 'resolved');
create type public.access_request_status as enum ('pending', 'approved', 'rejected');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null unique,
  display_name text not null,
  role public.app_role not null default 'member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.departments (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  normalized_name text not null unique,
  department_id uuid references public.departments (id) on delete set null,
  org_position text,
  status public.member_status not null default 'active',
  auth_user_id uuid unique references public.profiles (id) on delete set null,
  symbolic_points_metadata jsonb,
  source_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.point_rules (
  id uuid primary key default gen_random_uuid(),
  category text not null,
  activity text not null,
  points numeric(10, 2),
  active boolean not null default true,
  source_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (category, activity)
);

create table public.import_batches (
  id uuid primary key default gen_random_uuid(),
  source_file_name text not null,
  source_file_hash text not null,
  imported_by uuid references public.profiles (id) on delete set null,
  imported_at timestamptz not null default now(),
  row_count integer not null default 0,
  unique (source_file_hash)
);

create table public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  member_id uuid references public.members (id) on delete set null,
  member_name_as_entered text,
  activity text not null,
  activity_type text,
  points numeric(10, 2) not null,
  transaction_date date,
  approval_status text not null,
  approved_by text,
  notes text,
  review_status public.review_status not null default 'clear',
  review_reason text,
  source_file_hash text,
  source_sheet text,
  source_row integer,
  source_key text unique,
  original_data jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index point_transactions_member_date_idx
  on public.point_transactions (member_id, transaction_date desc);
create index point_transactions_status_date_idx
  on public.point_transactions (approval_status, transaction_date desc);
create index point_transactions_review_idx
  on public.point_transactions (review_status, created_at desc);

create table public.import_issues (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.import_batches (id) on delete cascade,
  source_sheet text not null,
  source_row integer,
  issue_code text not null,
  severity text not null check (severity in ('warning', 'review')),
  message text not null,
  original_data jsonb not null default '{}'::jsonb,
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id) on delete set null,
  resolution_note text,
  created_at timestamptz not null default now(),
  unique (batch_id, source_sheet, source_row, issue_code)
);

create table public.access_requests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null,
  department text,
  requested_role public.app_role not null default 'member',
  message text,
  status public.access_request_status not null default 'pending',
  reviewed_by uuid references public.profiles (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now()
);

create unique index access_requests_one_pending_per_email
  on public.access_requests (lower(email))
  where status = 'pending';

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles (id) on delete set null,
  actor_email text,
  action text not null,
  entity_type text not null,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  created_at timestamptz not null default now()
);

create index audit_logs_created_at_idx on public.audit_logs (created_at desc);

create or replace function public.current_app_role()
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create or replace function public.is_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() in ('manager', 'admin'), false)
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(public.current_app_role() = 'admin', false)
$$;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, display_name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'full_name', split_part(coalesce(new.email, ''), '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_auth_user();

create or replace function public.write_audit_log()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  before_row jsonb;
  after_row jsonb;
  entity_key text;
  actor_email_value text;
begin
  if tg_op = 'INSERT' then
    before_row := null;
    after_row := to_jsonb(new);
    entity_key := after_row ->> 'id';
  elsif tg_op = 'DELETE' then
    before_row := to_jsonb(old);
    after_row := null;
    entity_key := before_row ->> 'id';
  else
    before_row := to_jsonb(old);
    after_row := to_jsonb(new);
    entity_key := after_row ->> 'id';
  end if;

  select email into actor_email_value
  from public.profiles
  where id = (select auth.uid());

  insert into public.audit_logs (
    actor_id, actor_email, action, entity_type, entity_id, before_data, after_data
  ) values (
    (select auth.uid()), actor_email_value, lower(tg_op), tg_table_name,
    entity_key, before_row, after_row
  );
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger audit_members
  after insert or update or delete on public.members
  for each row execute procedure public.write_audit_log();
create trigger audit_departments
  after insert or update or delete on public.departments
  for each row execute procedure public.write_audit_log();
create trigger audit_point_rules
  after insert or update or delete on public.point_rules
  for each row execute procedure public.write_audit_log();
create trigger audit_point_transactions
  after insert or update or delete on public.point_transactions
  for each row execute procedure public.write_audit_log();
create trigger audit_profiles
  after insert or update or delete on public.profiles
  for each row execute procedure public.write_audit_log();
create trigger audit_access_requests
  after insert or update or delete on public.access_requests
  for each row execute procedure public.write_audit_log();
create trigger audit_import_batches
  after insert or update or delete on public.import_batches
  for each row execute procedure public.write_audit_log();
create trigger audit_import_issues
  after insert or update or delete on public.import_issues
  for each row execute procedure public.write_audit_log();

alter table public.profiles enable row level security;
alter table public.departments enable row level security;
alter table public.members enable row level security;
alter table public.point_rules enable row level security;
alter table public.import_batches enable row level security;
alter table public.point_transactions enable row level security;
alter table public.import_issues enable row level security;
alter table public.access_requests enable row level security;
alter table public.audit_logs enable row level security;

create policy "Profiles readable by self or admins"
  on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_admin());
create policy "Profiles manageable by admins"
  on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Departments readable by authenticated users"
  on public.departments for select to authenticated using (true);
create policy "Departments managed by admins"
  on public.departments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Members readable by admins or own members"
  on public.members for select to authenticated
  using (public.is_admin() or auth_user_id = (select auth.uid()));
create policy "Members managed by admins"
  on public.members for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Point rules readable by authenticated users"
  on public.point_rules for select to authenticated using (true);
create policy "Point rules managed by admins"
  on public.point_rules for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Import batches readable by admins"
  on public.import_batches for select to authenticated using (public.is_admin());
create policy "Import batches managed by admins"
  on public.import_batches for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Transactions readable by admins and owning members"
  on public.point_transactions for select to authenticated
  using (
    public.is_admin()
    or member_id in (select id from public.members where auth_user_id = (select auth.uid()))
  );
create policy "Transactions managed by admins"
  on public.point_transactions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Import issues readable by admins"
  on public.import_issues for select to authenticated using (public.is_admin());
create policy "Import issues managed by admins"
  on public.import_issues for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Access requests insertable by visitors"
  on public.access_requests for insert to anon, authenticated
  with check (
    status = 'pending'
    and reviewed_by is null
    and reviewed_at is null
    and requested_role in ('member', 'manager')
  );
create policy "Access requests readable by admins"
  on public.access_requests for select to authenticated using (public.is_admin());
create policy "Access requests managed by admins"
  on public.access_requests for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Audit logs readable by admins"
  on public.audit_logs for select to authenticated using (public.is_admin());

create or replace view public.leaderboard_totals as
with member_totals as (
  select
    m.id as member_id,
    m.name as member_name,
    d.name as department,
    m.org_position,
    case
      when m.org_position = 'Member' then 'members'
      when m.org_position in ('Head', 'President', 'Vice President') then 'managers'
    end as competition_type,
    coalesce(sum(t.points), 0)::numeric(12, 2) as total_points
  from public.members m
  left join public.departments d on d.id = m.department_id
  left join public.point_transactions t
    on t.member_id = m.id
    and lower(trim(t.approval_status)) = 'approved'
    and t.review_status in ('clear', 'resolved')
    and t.points is not null
    and t.transaction_date is not null
  where m.status = 'active'
    and m.org_position in ('Member', 'Head', 'President', 'Vice President')
  group by m.id, m.name, d.name, m.org_position
),
ranked_members as (
  select
    member_id,
    member_name,
    department,
    org_position,
    competition_type,
    total_points,
    rank() over (
      partition by competition_type
      order by total_points desc
    ) as overall_rank
  from member_totals
)
select
  member_id,
  member_name,
  department,
  org_position,
  competition_type,
  total_points,
  overall_rank
from ranked_members;

create or replace view public.monthly_top_three as
with monthly_totals as (
  select
    date_trunc('month', t.transaction_date)::date as month_start,
    m.id as member_id,
    m.name as member_name,
    d.name as department,
    case
      when m.org_position = 'Member' then 'members'
      when m.org_position in ('Head', 'President', 'Vice President') then 'managers'
    end as competition_type,
    sum(t.points)::numeric(12, 2) as total_points
  from public.point_transactions t
  join public.members m on m.id = t.member_id
  left join public.departments d on d.id = m.department_id
  where lower(trim(t.approval_status)) = 'approved'
    and t.review_status in ('clear', 'resolved')
    and t.points is not null
    and t.transaction_date is not null
    and m.status = 'active'
    and m.org_position in ('Member', 'Head', 'President', 'Vice President')
  group by date_trunc('month', t.transaction_date)::date, m.id, m.name, d.name, m.org_position
),
ranked_monthly as (
  select
    month_start,
    member_id,
    member_name,
    department,
    competition_type,
    total_points,
    rank() over (
      partition by month_start, competition_type
      order by total_points desc
    ) as month_rank
  from monthly_totals
)
select
  month_start,
  member_id,
  member_name,
  department,
  competition_type,
  total_points,
  month_rank
from ranked_monthly
where month_rank <= 3;

revoke all on all tables in schema public from anon, authenticated;

grant usage on schema public to anon, authenticated;
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant select on public.departments to authenticated;
grant insert, update on public.departments to authenticated;
grant select (id, name, normalized_name, department_id, org_position, status)
  on public.members to authenticated;
grant insert, update on public.members to authenticated;
grant select (id, category, activity, points, active)
  on public.point_rules to authenticated;
grant insert, update on public.point_rules to authenticated;
grant select on public.leaderboard_totals, public.monthly_top_three to authenticated;
grant select (
  id, member_id, member_name_as_entered, activity, activity_type, points,
  transaction_date, approval_status, approved_by, notes, review_status,
  review_reason, source_file_hash, source_sheet, source_row, source_key,
  created_by, created_at, updated_at
) on public.point_transactions to authenticated;
grant insert (
  member_id, member_name_as_entered, activity, activity_type, points,
  transaction_date, approval_status, approved_by, notes, review_status,
  review_reason, source_file_hash, source_sheet, source_row, source_key,
  original_data, created_by
) on public.point_transactions to authenticated;
grant update (
  member_id, member_name_as_entered, activity, activity_type, points,
  transaction_date, approval_status, approved_by, notes, review_status,
  review_reason, updated_at
) on public.point_transactions to authenticated;
grant select (id, email, display_name, role, created_at, updated_at)
  on public.profiles to authenticated;
grant update on public.profiles to authenticated;
grant insert (full_name, email, department, requested_role, message)
  on public.access_requests to anon, authenticated;
grant select, update on public.access_requests to authenticated;
grant select on public.audit_logs to authenticated;
