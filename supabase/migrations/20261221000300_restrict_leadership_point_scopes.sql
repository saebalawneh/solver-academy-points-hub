begin;

create or replace function public.current_user_is_founder()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select exists (
    select 1
    from public.members as member
    where member.auth_user_id = (select auth.uid())
      and member.org_position = 'Founder'
  )
$function$;

create or replace function public.current_member_org_position()
returns text
language sql
stable
security definer
set search_path = ''
as $function$
  select member.org_position
  from public.members as member
  where member.auth_user_id = (select auth.uid())
  limit 1
$function$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select (
    public.is_super_admin()
    or coalesce(public.current_app_role() = 'admin', false)
  ) and not public.current_user_is_founder()
$function$;

create or replace function public.is_manager_or_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select not public.current_user_is_founder()
    and (
      public.is_admin()
      or coalesce(public.current_app_role() = 'manager', false)
    )
$function$;

create or replace function public.user_can_manage_department(target_department_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select not public.current_user_is_founder()
    and (
      public.is_admin()
      or (
        public.current_app_role() = 'manager'
        and exists (
          select 1
          from public.profile_departments as profile_department
          where profile_department.profile_id = (select auth.uid())
            and profile_department.department_id = target_department_id
        )
      )
    )
$function$;

create or replace function public.user_can_manage_member(target_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select not public.current_user_is_founder()
    and (
      public.is_admin()
      or exists (
        select 1
        from public.members as member
        join public.profile_departments as profile_department
          on profile_department.department_id = member.department_id
        where member.id = target_member_id
          and profile_department.profile_id = (select auth.uid())
          and public.current_app_role() = 'manager'
      )
    )
$function$;

create or replace function public.can_manage_point_transaction(target_member_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select case
    when exists (
      select 1
      from public.members as target_member
      where target_member.id = target_member_id
        and target_member.org_position = 'Founder'
    ) then false
    when public.current_user_is_founder() then exists (
      select 1
      from public.members as target_member
      where target_member.id = target_member_id
        and target_member.status = 'active'
        and target_member.org_position in ('President', 'Vice President')
    )
    else coalesce(public.is_admin(), false)
      or public.user_can_manage_member(target_member_id)
  end
$function$;

revoke all on function public.current_user_is_founder() from public, anon;
revoke all on function public.current_member_org_position() from public, anon;
revoke all on function public.can_manage_point_transaction(uuid) from public, anon;
grant execute on function public.current_user_is_founder() to authenticated;
grant execute on function public.current_member_org_position() to authenticated;
grant execute on function public.can_manage_point_transaction(uuid) to authenticated;

drop policy if exists "Historical transaction archive readable by admins"
  on public.historical_transaction_archive;
create policy "Historical transaction archive readable by admins"
  on public.historical_transaction_archive for select to authenticated
  using (
    coalesce(public.is_admin(), false)
    and not public.current_user_is_founder()
  );

drop policy if exists "Members readable by admins, own members, and scoped managers"
  on public.members;
create policy "Members readable by scoped users and founder award targets"
  on public.members for select to authenticated
  using (
    (
      coalesce(public.is_admin(), false)
      and not public.current_user_is_founder()
    )
    or auth_user_id = (select auth.uid())
    or (
      not public.current_user_is_founder()
      and public.user_can_manage_department(department_id)
    )
    or (
      public.current_user_is_founder()
      and status = 'active'
      and org_position in ('President', 'Vice President')
    )
  );

drop policy if exists "Transactions readable by admin, assigned managers, or owning member"
  on public.point_transactions;
drop policy if exists "Transactions inserted by admin or assigned manager"
  on public.point_transactions;
drop policy if exists "Transactions updated by admin or assigned manager"
  on public.point_transactions;
create policy "Transactions readable by authorized evaluators or owner"
  on public.point_transactions for select to authenticated
  using (
    public.can_manage_point_transaction(member_id)
    or member_id = (select public.current_member_id())
  );
create policy "Transactions inserted by authorized evaluators"
  on public.point_transactions for insert to authenticated
  with check (public.can_manage_point_transaction(member_id));
create policy "Transactions updated by authorized evaluators"
  on public.point_transactions for update to authenticated
  using (public.can_manage_point_transaction(member_id))
  with check (public.can_manage_point_transaction(member_id));

drop policy if exists "Audit logs readable by admins or assigned managers"
  on public.audit_logs;
create policy "Audit logs readable by admins or assigned managers"
  on public.audit_logs for select to authenticated
  using (
    (
      coalesce(public.is_admin(), false)
      and not public.current_user_is_founder()
    )
    or (
      public.current_app_role() = 'manager'
      and not public.current_user_is_founder()
      and department_id in (
        select profile_department.department_id
        from public.profile_departments as profile_department
        where profile_department.profile_id = (select auth.uid())
      )
    )
  );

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
as $function$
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
  if exists (
    select 1
    from public.members as member
    where member.auth_user_id = target_profile_id
      and member.org_position = 'Founder'
  ) and target_role <> 'member' then
    raise exception 'Founder application access must remain separate and non-privileged.';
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
$function$;

commit;
