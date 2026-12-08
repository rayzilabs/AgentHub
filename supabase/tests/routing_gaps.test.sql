begin;
create extension if not exists pgtap with schema extensions;
set local role postgres;
set local search_path to public, extensions;
select plan(8);

select has_table('public', 'routing_gaps', '有 routing_gaps');
select ok((select relrowsecurity from pg_class where oid = 'public.routing_gaps'::regclass), 'routing_gaps 開啟 RLS');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'routing_gaps'), 0, 'routing_gaps 沒有任何 policy');
-- runtime 帳號用 authenticated 角色，所以這裡也涵蓋「runtime 帳號碰不到」
select ok(
  not has_table_privilege('anon', 'public.routing_gaps', 'select')
  and not has_table_privilege('anon', 'public.routing_gaps', 'insert')
  and not has_table_privilege('anon', 'public.routing_gaps', 'delete')
  and not has_table_privilege('authenticated', 'public.routing_gaps', 'select')
  and not has_table_privilege('authenticated', 'public.routing_gaps', 'insert')
  and not has_table_privilege('authenticated', 'public.routing_gaps', 'delete'),
  'anon 與 authenticated 沒有 select／insert／delete 權限');

select throws_ok($$ insert into public.routing_gaps (summary) values ('') $$, '23514', null, '空摘要寫不進去');
select throws_ok($$ insert into public.routing_gaps (summary) values (repeat('字', 301)) $$, '23514', null, '超過 300 字寫不進去');
select lives_ok($$ insert into public.routing_gaps (summary) values ('升學輔導') $$, '正常摘要可以寫入');
select is((select count(*)::int from public.routing_gaps where summary = '升學輔導'), 1, '寫入的摘要查得到');

select * from finish();
rollback;
