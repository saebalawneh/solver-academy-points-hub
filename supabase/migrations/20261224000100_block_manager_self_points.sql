-- Department managers cannot add, approve, or edit their own points.
-- A manager account must be linked to a member record, otherwise "own points" cannot be detected.
-- Admins, Super Admins, and the Founder scope are unchanged.
begin;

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
    when coalesce(public.is_admin(), false) then true
    else public.current_member_id() is not null
      and target_member_id is distinct from public.current_member_id()
      and public.user_can_manage_member(target_member_id)
  end
$function$;

commit;
