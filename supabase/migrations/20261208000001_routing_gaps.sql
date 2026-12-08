-- 建立專案時沒有顧問接得住的需求：只存模型寫的一句摘要與時間，保存 180 天；只有 service_role 讀寫
create table public.routing_gaps (
  id bigint generated always as identity primary key,
  summary text not null check (char_length(summary) between 1 and 300),
  created_at timestamptz not null default now()
);
alter table public.routing_gaps enable row level security;
revoke all on public.routing_gaps from anon, authenticated;
create index routing_gaps_created_at on public.routing_gaps (created_at);
