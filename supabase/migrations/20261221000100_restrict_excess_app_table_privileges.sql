begin;

revoke references, trigger, truncate, maintain
  on table public.profile_departments, public.organization_assignments
  from anon, authenticated;

-- Only the creating role's defaults apply. Leave platform-owned defaults,
-- other schemas, service_role and all application DML grants unchanged.
alter default privileges for role postgres in schema public
  revoke references, trigger, truncate, maintain on tables
  from anon, authenticated;

-- Schema revokes cannot override global grants. Stop atomically if a broader
-- grant remains instead of revoking privileges across the whole database.
do $acl$
begin
  if exists (
    select 1
    from pg_catalog.pg_default_acl d
    cross join lateral pg_catalog.aclexplode(d.defaclacl) p
    cross join (values ('anon'::regrole), ('authenticated'::regrole)) client(id)
    where d.defaclrole = 'postgres'::regrole
      and d.defaclobjtype = 'r'
      and d.defaclnamespace in (0, 'public'::regnamespace)
      and p.privilege_type in ('REFERENCES', 'TRIGGER', 'TRUNCATE', 'MAINTAIN')
      and case when p.grantee = 0 then true -- PUBLIC
               else pg_catalog.pg_has_role(client.id, p.grantee, 'USAGE')
                 or pg_catalog.pg_has_role(client.id, p.grantee, 'SET')
          end
  ) then
    raise exception 'Unsafe postgres table defaults remain for API roles'
      using hint = 'Review global, PUBLIC and inherited grants separately before retrying.';
  end if;
end;
$acl$;

commit;
