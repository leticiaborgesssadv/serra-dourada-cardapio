-- Meta do bar (so a noite) e faixas de premio: [{"de": valor, "premios": [1o, 2o, 3o]}]
alter table public.meta_faturamento alter column valor_meta drop not null;
alter table public.meta_faturamento add column if not exists meta_bar numeric check (meta_bar > 0), add column if not exists faixas_bar jsonb;
-- Relatorio "Servico por funcionario" do Colibri, por dia.
create table if not exists public.venda_garcom_dia (
  funcionario_id uuid not null references public.funcionario(id) on delete cascade,
  dia date not null,
  venda numeric(12,2) not null,
  servico_calculado numeric(12,2) not null default 0,
  servico_recebido numeric(12,2) not null default 0,
  primary key (funcionario_id, dia)
);
alter table public.venda_garcom_dia enable row level security;
create policy gerencia_all on public.venda_garcom_dia for all to authenticated
  using (public.tem_papel(array['gerencia'])) with check (public.tem_papel(array['gerencia']));
revoke all on public.venda_garcom_dia from anon, authenticated;
grant select, insert, update, delete on public.venda_garcom_dia to authenticated;
