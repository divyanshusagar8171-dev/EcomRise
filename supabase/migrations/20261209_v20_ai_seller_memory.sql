create table public.ai_seller_memory (
 user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
 seller_id uuid not null references public.sellers(id) on delete cascade,
 platform text not null check (platform in ('Flipkart','Meesho','Amazon','Shopsy')),
 preferences text not null default '' check (char_length(preferences)<=1500),
 feedback text not null default '' check (char_length(feedback)<=1500),
 updated_at timestamptz not null default now(),
 primary key(user_id,seller_id,platform)
);
alter table public.ai_seller_memory enable row level security;
revoke all on public.ai_seller_memory from anon, authenticated;
grant select,insert,update,delete on public.ai_seller_memory to authenticated;
create policy ai_memory_admin_own on public.ai_seller_memory for all to authenticated
using (user_id=(select auth.uid()) and exists(select 1 from public.staff_roles r where r.user_id=(select auth.uid()) and r.role='admin') and exists(select 1 from public.sellers s where s.id=seller_id))
with check (user_id=(select auth.uid()) and exists(select 1 from public.staff_roles r where r.user_id=(select auth.uid()) and r.role='admin') and exists(select 1 from public.sellers s where s.id=seller_id));