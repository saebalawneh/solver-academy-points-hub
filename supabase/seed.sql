-- Fictional demo data for local development and screenshots. No real people.
-- Run once on an empty database, after the migrations.
begin;

alter table public.point_transactions disable trigger point_transactions_admin_review_insert;

insert into public.departments (name) values
  ('Technical'), ('Design'), ('Public Relations'), ('Social Media')
on conflict (name) do nothing;

insert into public.members (name, normalized_name, department_id, org_position)
select m.name, lower(m.name), d.id, m.position
from (values
  ('Alex Morgan',  'Technical',        'Head'),
  ('Jamie Carter', 'Technical',        'Member'),
  ('Riley Brooks', 'Technical',        'Member'),
  ('Sam Rivera',   'Design',           'Head'),
  ('Taylor Reed',  'Design',           'Member'),
  ('Jordan Blake', 'Public Relations', 'Head'),
  ('Casey Quinn',  'Public Relations', 'Member'),
  ('Morgan Ellis', 'Social Media',     'Head'),
  ('Avery Stone',  'Social Media',     'Member'),
  ('Drew Parker',  'Social Media',     'Member')
) as m(name, department, position)
join public.departments as d on d.name = m.department;

insert into public.point_rules (category, activity, points) values
  ('Events',     'Led a workshop',           25),
  ('Events',     'Attended a meeting',        5),
  ('Content',    'Published a post',         10),
  ('Technical',  'Shipped a project task',   15),
  ('Community',  'Helped a teammate',         4);

insert into public.point_transactions
  (member_id, member_name_as_entered, activity, points, transaction_date, approval_status, approved_by)
select m.id, m.name, r.activity, r.points,
  current_date - ((row_number() over (order by m.name, r.activity))::int % 40),
  'Approved', 'Demo Admin'
from public.members as m
cross join public.point_rules as r
where (length(m.name) + length(r.activity)) % 3 <> 0;

alter table public.point_transactions enable trigger point_transactions_admin_review_insert;

commit;
