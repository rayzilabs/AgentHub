-- 官方工具箱：平台維護的一批 skill（例如 docx、pdf），範本可勾選要帶哪幾個
-- 勾選存在範本的 toolbox 欄位，刻意不複製進 agent_instances：
-- runtime 即時讀範本，官方更新工具箱或創作者改勾選後，已租用的顧問下一次對話就生效

create table public.toolbox_skills (
  name text primary key,
  title text not null,
  summary text not null,
  skills jsonb not null,
  zip_path text not null,
  updated_at timestamptz not null default now()
);
alter table public.toolbox_skills enable row level security;
revoke all on public.toolbox_skills from anon, authenticated;
-- 一般使用者沒有任何 policy，網站用 service role 讀寫

alter table public.agent_templates add column toolbox text[] not null default '{}';

-- 欄位層級 grant 是累加的（原本只開 id、creator_id），這裡補上 toolbox
grant select (toolbox) on public.agent_templates to authenticated;

-- toolbox_skills 是全平台共用的目錄：任何 runtime 帳號都能讀，只能讀這三欄
grant select (name, skills, zip_path) on public.toolbox_skills to authenticated;
create policy runtime_read on public.toolbox_skills for select to authenticated
  using (public.runtime_project() is not null);

-- Storage：工具箱的 skill zip 任何 runtime 帳號都能下載
create policy runtime_read_toolbox on storage.objects for select to authenticated
  using (bucket_id = 'skills'
         and public.runtime_project() is not null
         and name in (select zip_path from public.toolbox_skills));
