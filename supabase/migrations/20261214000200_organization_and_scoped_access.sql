alter table public.profiles
  add column is_super_admin boolean not null default false;

alter table public.audit_logs
  add column department_id uuid references public.departments (id) on delete set null;

alter table public.point_transactions
  alter column activity drop not null,
  alter column points drop not null,
  alter column approval_status drop not null;

create table public.profile_departments (
  profile_id uuid not null references public.profiles (id) on delete cascade,
  department_id uuid not null references public.departments (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (profile_id, department_id)
);

create table public.organization_assignments (
  id uuid primary key default gen_random_uuid(),
  source_key text not null unique,
  official_name text not null,
  department_id uuid references public.departments (id) on delete set null,
  org_position text not null,
  is_founder boolean not null default false,
  access_role text check (access_role in ('super_admin', 'admin', 'manager')),
  match_status text not null check (match_status in ('confirmed', 'needs_confirmation', 'unmatched')),
  matched_member_id uuid references public.members (id) on delete set null,
  candidate_member_ids uuid[] not null default '{}'::uuid[],
  candidate_workbook_names jsonb not null default '[]'::jsonb,
  review_note text,
  source_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index organization_assignments_review_idx
  on public.organization_assignments (match_status, official_name);

alter table public.profile_departments enable row level security;
alter table public.organization_assignments enable row level security;

create or replace function public.is_super_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select is_super_admin from public.profiles where id = (select auth.uid())),
    false
  )
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_super_admin()
    or coalesce(public.current_app_role() = 'admin', false)
$$;

create or replace function public.is_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or coalesce(public.current_app_role() = 'manager', false)
$$;

create or replace function public.user_can_manage_department(target_department_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or (
      public.current_app_role() = 'manager'
      and exists (
        select 1
        from public.profile_departments pd
        where pd.profile_id = (select auth.uid())
          and pd.department_id = target_department_id
      )
    )
$$;

create or replace function public.user_can_manage_member(target_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_admin()
    or exists (
      select 1
      from public.members m
      join public.profile_departments pd on pd.department_id = m.department_id
      where m.id = target_member_id
        and pd.profile_id = (select auth.uid())
        and public.current_app_role() = 'manager'
    )
$$;

create or replace function public.current_member_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select id from public.members where auth_user_id = (select auth.uid()) limit 1
$$;

revoke all on function public.is_super_admin() from public, anon;
revoke all on function public.current_app_role() from public, anon;
revoke all on function public.is_admin() from public, anon;
revoke all on function public.is_manager_or_admin() from public, anon;
revoke all on function public.user_can_manage_department(uuid) from public, anon;
revoke all on function public.user_can_manage_member(uuid) from public, anon;
revoke all on function public.current_member_id() from public, anon;
grant execute on function public.is_super_admin() to authenticated;
grant execute on function public.current_app_role() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_manager_or_admin() to authenticated;
grant execute on function public.user_can_manage_department(uuid) to authenticated;
grant execute on function public.user_can_manage_member(uuid) to authenticated;
grant execute on function public.current_member_id() to authenticated;

drop policy "Profiles manageable by admins" on public.profiles;
revoke update on public.profiles from authenticated;

drop policy if exists "Members readable by authenticated users" on public.members;
drop policy if exists "Members readable by admins or own members" on public.members;
create policy "Members readable by admins, own members, and scoped managers"
  on public.members for select to authenticated
  using (
    public.is_admin()
    or auth_user_id = (select auth.uid())
    or public.user_can_manage_department(department_id)
  );

drop policy if exists "Transactions readable by managers and owning members" on public.point_transactions;
drop policy if exists "Transactions readable by admins and owning members" on public.point_transactions;
drop policy if exists "Transactions managed by managers" on public.point_transactions;
drop policy if exists "Transactions managed by admins" on public.point_transactions;
create policy "Transactions readable by admin, assigned managers, or owning member"
  on public.point_transactions for select to authenticated
  using (
    public.is_admin()
    or public.user_can_manage_member(member_id)
    or member_id = (select public.current_member_id())
  );
create policy "Transactions inserted by admin or assigned manager"
  on public.point_transactions for insert to authenticated
  with check (public.user_can_manage_member(member_id));
create policy "Transactions updated by admin or assigned manager"
  on public.point_transactions for update to authenticated
  using (public.user_can_manage_member(member_id))
  with check (public.user_can_manage_member(member_id));

drop policy if exists "Import issues readable by managers" on public.import_issues;
drop policy if exists "Import issues readable by admins" on public.import_issues;
create policy "Import issues readable by admins"
  on public.import_issues for select to authenticated using (public.is_admin());

drop policy "Audit logs readable by admins" on public.audit_logs;
drop policy if exists "Audit logs insertable by managers" on public.audit_logs;
revoke all on public.audit_logs from anon, authenticated;
create policy "Audit logs readable by admins or assigned managers"
  on public.audit_logs for select to authenticated
  using (
    public.is_admin()
    or (
      public.current_app_role() = 'manager'
      and department_id in (
        select pd.department_id
        from public.profile_departments pd
        where pd.profile_id = (select auth.uid())
      )
    )
  );

create policy "Managers read own department assignments"
  on public.profile_departments for select to authenticated
  using (profile_id = (select auth.uid()) or public.is_admin());
create policy "Admins manage profile department assignments"
  on public.profile_departments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "Organization structure readable by admins"
  on public.organization_assignments for select to authenticated using (public.is_admin());
create policy "Organization structure managed by admins"
  on public.organization_assignments for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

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
  department_key uuid;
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

  if tg_table_name = 'members' then
    department_key := coalesce((after_row ->> 'department_id')::uuid, (before_row ->> 'department_id')::uuid);
  elsif tg_table_name = 'organization_assignments' then
    department_key := coalesce((after_row ->> 'department_id')::uuid, (before_row ->> 'department_id')::uuid);
  elsif tg_table_name = 'profile_departments' then
    department_key := coalesce((after_row ->> 'department_id')::uuid, (before_row ->> 'department_id')::uuid);
    entity_key := coalesce(after_row ->> 'profile_id', before_row ->> 'profile_id')
      || ':' || coalesce(after_row ->> 'department_id', before_row ->> 'department_id');
  elsif tg_table_name = 'point_transactions' then
    select department_id into department_key
    from public.members
    where id = coalesce((after_row ->> 'member_id')::uuid, (before_row ->> 'member_id')::uuid);
  end if;

  select email into actor_email_value
  from public.profiles
  where id = (select auth.uid());

  insert into public.audit_logs (
    actor_id, actor_email, action, entity_type, entity_id, department_id, before_data, after_data
  ) values (
    (select auth.uid()), actor_email_value, lower(tg_op), tg_table_name,
    entity_key, department_key, before_row, after_row
  );
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger audit_organization_assignments
  after insert or update or delete on public.organization_assignments
  for each row execute procedure public.write_audit_log();

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger set_profiles_updated_at
  before update on public.profiles
  for each row execute procedure public.set_updated_at();
create trigger set_members_updated_at
  before update on public.members
  for each row execute procedure public.set_updated_at();
create trigger set_rules_updated_at
  before update on public.point_rules
  for each row execute procedure public.set_updated_at();
create trigger set_transactions_updated_at
  before update on public.point_transactions
  for each row execute procedure public.set_updated_at();
create trigger set_organization_assignments_updated_at
  before update on public.organization_assignments
  for each row execute procedure public.set_updated_at();

grant select on public.profile_departments to authenticated;
grant select on public.organization_assignments to authenticated;
grant insert, update on public.organization_assignments to authenticated;
grant all on public.profile_departments, public.organization_assignments to service_role;
grant select (id, email, display_name, role, is_super_admin, created_at, updated_at)
  on public.profiles to authenticated;
grant select on public.audit_logs to authenticated;

create or replace function public.confirm_organization_assignment(
  target_assignment_id uuid,
  target_member_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  assignment_row public.organization_assignments%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;

  select * into assignment_row
  from public.organization_assignments
  where id = target_assignment_id
  for update;
  if not found then
    raise exception 'Organization assignment not found.';
  end if;

  if not exists (select 1 from public.members where id = target_member_id) then
    raise exception 'Selected member not found.';
  end if;

  update public.members
  set department_id = assignment_row.department_id,
      org_position = assignment_row.org_position
  where id = target_member_id;

  update public.organization_assignments
  set match_status = 'confirmed',
      matched_member_id = target_member_id
  where id = target_assignment_id;
end;
$$;

create or replace function public.set_profile_access(
  target_profile_id uuid,
  target_role public.app_role,
  target_is_super_admin boolean,
  target_department_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'Administrator access is required.';
  end if;
  if not public.is_super_admin()
    and (target_role = 'admin' or target_is_super_admin) then
    raise exception 'Only a Super Admin can grant administrator access.';
  end if;
  if not public.is_super_admin()
    and exists (
      select 1 from public.profiles
      where id = target_profile_id and is_super_admin
    ) then
    raise exception 'Only a Super Admin can change Super Admin access.';
  end if;
  if public.is_super_admin()
    and target_profile_id = (select auth.uid())
    and not target_is_super_admin
    and not exists (
      select 1 from public.profiles
      where id <> target_profile_id and is_super_admin
    ) then
    raise exception 'The last Super Admin cannot remove their own access.';
  end if;
  if target_is_super_admin and target_role <> 'admin' then
    raise exception 'A Super Admin must have the admin role.';
  end if;
  if target_role <> 'manager' and coalesce(cardinality(target_department_ids), 0) > 0 then
    raise exception 'Department assignments are only valid for managers.';
  end if;
  if target_role = 'manager' and coalesce(cardinality(target_department_ids), 0) = 0 then
    raise exception 'A manager must be assigned to at least one department.';
  end if;
  if not exists (select 1 from public.profiles where id = target_profile_id) then
    raise exception 'Profile not found.';
  end if;

  update public.profiles
  set role = target_role,
      is_super_admin = target_is_super_admin
  where id = target_profile_id;

  delete from public.profile_departments where profile_id = target_profile_id;
  if target_role = 'manager' then
    insert into public.profile_departments (profile_id, department_id)
    select target_profile_id, department_id
    from (select distinct unnest(coalesce(target_department_ids, '{}'::uuid[])) as department_id) selected;
  end if;
end;
$$;

create trigger audit_profile_departments
  after insert or update or delete on public.profile_departments
  for each row execute procedure public.write_audit_log();

revoke all on function public.confirm_organization_assignment(uuid, uuid) from public, anon;
revoke all on function public.set_profile_access(uuid, public.app_role, boolean, uuid[]) from public, anon;
grant execute on function public.confirm_organization_assignment(uuid, uuid) to authenticated;
grant execute on function public.set_profile_access(uuid, public.app_role, boolean, uuid[]) to authenticated;
