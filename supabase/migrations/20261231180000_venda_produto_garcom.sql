-- Relatorio "Vendas por funcionarios" do Colibri: produtos por garcom no mes. "grupo" = produto estrategico do regulamento.
create table if not exists public.venda_produto_garcom (
  funcionario_id uuid not null references public.funcionario(id) on delete cascade,
  mes date not null,
  produto text not null,
  grupo text,
  qtd numeric(12,3) not null,
  valor numeric(12,2) not null,
  primary key (funcionario_id, mes, produto)
);
alter table public.venda_produto_garcom enable row level security;
create policy gerencia_all on public.venda_produto_garcom for all to authenticated
  using (public.tem_papel(array['gerencia'])) with check (public.tem_papel(array['gerencia']));
revoke all on public.venda_produto_garcom from anon, authenticated;
grant select, insert, update, delete on public.venda_produto_garcom to authenticated;
