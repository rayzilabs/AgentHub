-- 顧問大類：固定清單（finance＝金融、business＝企業營運），空字串＝未選；中文名稱在 apps/web/lib/domains.ts
alter table public.agent_templates
  add column domain text not null default ''
  check (domain in ('', 'finance', 'business'));

update public.agent_templates set domain = 'finance' where id in (
  '118095e9-b7ca-4028-8db2-9b2190ad0928', 'a62f32e1-a19f-46df-b556-4c9eb394ddae', 'cecabaf8-9fcc-4f36-b5c1-56714254bdf2',
  '60551e1e-198d-4132-a084-90a844f32433', '2d03f4f8-0270-420f-98f4-c2f54b7c9b85', '4fc48a68-8e96-4c91-8c0c-37851f545d4f',
  'cb6fcb60-8bd2-404c-9949-2b8d479dac59', 'c11ac871-48c7-46b5-941c-d3ec939d3857', '9bf604a5-0051-4aa3-952a-1aa3571de1d5',
  'f479454c-9d34-4cc5-9ea4-b6151f57b28e',
  -- 已下架的三位示範顧問（金融法規／金融授信／財務分析），之後重新上架時不用再補
  'cf7a58a9-689a-4f76-8e32-b4e2a1ae8ed3', '0402d638-5938-4fd8-9873-c44e67877318', 'b2b556a4-6a25-48ff-a790-61fd19376172'
);

update public.agent_templates set domain = 'business' where id in (
  'e92235ab-fd0c-431e-9e02-c8af9720f73b', '59bef85f-d2cb-4b5d-bd16-3c242a08fdf9', '0cb6b401-ebc2-48fc-a954-86c9c122b492',
  'fc0854e1-e651-4424-980f-9fef11e28377', 'ea2ca119-8397-4e81-98c6-2698978553bc', '90a2627a-2306-44bc-a069-90d746e2b923'
);
