
-- Staged schema: copy into a CLI-generated migration after review. No existing tables altered.
begin;
create table public.billing_orders (
 id uuid primary key default gen_random_uuid(),
 seller_id uuid not null references public.sellers(id),
 owner_id uuid not null references auth.users(id),
 customer_name text not null, customer_email text not null, customer_address text not null,
 merchant_name text not null, merchant_address text not null,
 plan text not null check (plan in ('Startup','Growth','Gold')),
 months int not null, sku int not null, platforms text[] not null,
 amount_paise int not null check (amount_paise > 0), currency text not null default 'INR' check(currency='INR'),
 mode text not null check(mode in ('test','live')),
 razorpay_order_id text unique, razorpay_payment_id text unique,
 created_at timestamptz not null default now(), paid_at timestamptz,
 invoice_number text unique, invoice_pdf text,
 pdf_ready boolean generated always as (invoice_pdf is not null) stored,
 email_sent_at timestamptz, email_started_at timestamptz,
 email_provider_id text, email_last_error text,
 fulfillment_request_id uuid unique references public.service_requests(id),
 check ((paid_at is null) = (razorpay_payment_id is null)),
 check ((paid_at is null) = (invoice_number is null))
);
create index billing_orders_owner_created on public.billing_orders(owner_id,created_at desc);
alter table public.billing_orders enable row level security;
revoke all on public.billing_orders from public, anon, authenticated;
grant select,insert,update on public.billing_orders to service_role;
create sequence public.billing_invoice_seq;
revoke all on sequence public.billing_invoice_seq from public, anon, authenticated;
grant usage,select on sequence public.billing_invoice_seq to service_role;

-- Service role only. Row lock and unique references make webhook delivery idempotent.
create function public.billing_capture(p_order text,p_payment text,p_amount int,p_mode text)
returns public.billing_orders
language plpgsql security invoker set search_path = '' as $$
declare b public.billing_orders; req uuid; num text;
begin
 select * into b from public.billing_orders where razorpay_order_id=p_order for update;
 if not found then raise exception 'unknown order'; end if;
 if b.amount_paise<>p_amount or b.mode<>p_mode then raise exception 'payment mismatch'; end if;
 if b.paid_at is not null then
   if b.razorpay_payment_id<>p_payment then raise exception 'payment conflict'; end if;
   return b;
 end if;
 num := case when b.mode='test' then 'TEST-' else 'ER-' end ||
   to_char(now() at time zone 'Asia/Kolkata','YYYY') || '-' ||
   lpad(nextval('public.billing_invoice_seq')::text,9,'0');
 -- A paid live order creates a new fulfillment request, never rewrites past plans.
 if b.mode='live' then
   insert into public.service_requests(seller_id,service,status)
   values(b.seller_id,b.plan || ' Plan | ' || b.months || ' month(s) | ' || b.sku ||
    ' SKUs | ' || array_to_string(b.platforms,', ') || ' | Verified payment ' || p_payment,'pending')
   returning id into req;
 end if;
 update public.billing_orders set razorpay_payment_id=p_payment,paid_at=now(),
   invoice_number=num,fulfillment_request_id=req where id=b.id returning * into b;
 return b;
end $$;
revoke all on function public.billing_capture(text,text,int,text) from public, anon, authenticated;
grant execute on function public.billing_capture(text,text,int,text) to service_role;
commit;
