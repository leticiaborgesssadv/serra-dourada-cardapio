-- Venda por dia, escala com horarios por periodo e copia das batidas do aparelho de ponto.
create table if not exists public.faturamento_dia (
  estabelecimento_id uuid not null references public.estabelecimento(id),
  dia date not null,
  almoco numeric(12,2) not null default 0,
  noite numeric(12,2) not null default 0,
  contas integer,
  fonte text not null default 'manual' check (fonte in ('colibri','manual')),
  atualizado_em timestamptz not null default now(),
  primary key (estabelecimento_id, dia)
);
alter table public.faturamento_dia enable row level security;
create policy gerencia_all on public.faturamento_dia for all to authenticated
  using (public.tem_papel(array['gerencia'])) with check (public.tem_papel(array['gerencia']));
revoke all on public.faturamento_dia from anon;
grant select, insert, update, delete on public.faturamento_dia to authenticated;
comment on table public.faturamento_dia is 'Venda por dia, sem taxa de servico e sem contas canceladas.';

-- Linha sem "entrada" = dia sem trabalho, com o motivo em "turno".
alter table public.escala
  add column if not exists entrada time, add column if not exists saida time,
  add column if not exists intervalo_de time, add column if not exists intervalo_ate time,
  add column if not exists inicio date, add column if not exists fim date;
alter table public.escala drop constraint if exists escala_funcionario_id_dia_semana_key;
alter table public.escala add constraint escala_funcionario_periodo_dia_key unique nulls not distinct (funcionario_id, inicio, dia_semana);

-- O registro oficial continua no aparelho.
alter table public.funcionario add column if not exists nome_ponto text;
create table if not exists public.ponto_batida (
  funcionario_id uuid not null references public.funcionario(id) on delete cascade,
  momento timestamptz not null,
  importado_em timestamptz not null default now(),
  primary key (funcionario_id, momento)
);
alter table public.ponto_batida enable row level security;
create policy gerencia_select on public.ponto_batida for select to authenticated using (public.tem_papel(array['gerencia']));
create policy gerencia_insert on public.ponto_batida for insert to authenticated with check (public.tem_papel(array['gerencia']));
revoke all on public.ponto_batida from anon, authenticated;
grant select, insert on public.ponto_batida to authenticated;
