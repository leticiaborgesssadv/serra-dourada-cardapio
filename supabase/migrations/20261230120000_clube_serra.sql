-- CLUBE SERRA. Aplicado no banco do site em 30/12/2026 (migração clube_serra).
-- Amplia a tabela cliente (hoje vazia) e cria as duas funções usadas pela página clube.html.
-- Selos, categorias e cashback entram depois em tabelas próprias, ligadas ao cliente.id.

alter table public.cliente
  add column if not exists numero_membro int unique,
  add column if not exists codigo_membro text unique,
  add column if not exists entrou_clube_em timestamptz,
  add column if not exists origem text,
  add column if not exists interesses text[] not null default '{}',
  add column if not exists aniversario_dia smallint,
  add column if not exists aniversario_mes smallint,
  add column if not exists consentimento_em timestamptz,
  add column if not exists consentimento_versao text,
  add column if not exists consentimento_retirado_em timestamptz;

create or replace function public.clube_cadastrar(
  p_nome text, p_telefone text, p_dia int, p_mes int,
  p_interesses text[], p_origem text, p_aceite boolean, p_versao text
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_letras constant text := '23456789ABCDEFGHJKMNPQRSTUVWXYZ'; -- sem 0/O, 1/I/L
  v_estab uuid;
  v_nome text := left(regexp_replace(trim(coalesce(p_nome, '')), '\s+', ' ', 'g'), 80);
  v_tel text := regexp_replace(coalesce(p_telefone, ''), '\D', '', 'g');
  v_aceite boolean := coalesce(p_aceite, false);
  v_versao text := left(coalesce(p_versao, ''), 40);
  v_origem text := case when p_origem in ('mesa','balcao','caixa','instagram','whatsapp','delivery') then p_origem else 'site' end;
  v_interesses text[];
  v_cli public.cliente%rowtype;
  v_numero int;
  v_codigo text;
begin
  if length(v_nome) < 2 then raise exception 'nome invalido'; end if;
  if v_tel !~ '^[1-9][1-9]9\d{8}$' then raise exception 'telefone invalido'; end if;
  if (p_dia is null) <> (p_mes is null) then raise exception 'aniversario incompleto'; end if;
  if p_dia is not null then perform make_date(2000, p_mes, p_dia); end if; -- recusa data que não existe
  if v_aceite and v_versao = '' then raise exception 'versao do aceite ausente'; end if;

  select coalesce(array_agg(distinct i), '{}') into v_interesses from unnest(p_interesses) i
    where i in ('almoco','delivery','happy_hour','musica','eventos');
  select id into strict v_estab from public.estabelecimento limit 1;

  -- Um cadastro por vez: garante numeração sem repetir e sem duplicar telefone.
  perform pg_advisory_xact_lock(hashtext('clube_serra'));
  select * into v_cli from public.cliente
    where estabelecimento_id = v_estab and right(regexp_replace(coalesce(telefone, ''), '\D', '', 'g'), 11) = v_tel
    order by numero_membro nulls last limit 1;

  -- Quem já é membro: não altera nome nem mostra o código a quem só digitou o telefone.
  if v_cli.numero_membro is not null then
    if v_aceite and not v_cli.consentimento_marketing then
      update public.cliente set consentimento_marketing = true, consentimento_em = now(),
        consentimento_versao = v_versao, consentimento_retirado_em = null where id = v_cli.id;
    end if;
    return jsonb_build_object('situacao', 'ja_membro');
  end if;

  select coalesce(max(numero_membro), 0) + 1 into v_numero from public.cliente;
  loop
    select 'SERRA-' || string_agg(substr(v_letras, 1 + floor(random() * length(v_letras))::int, 1), '') into v_codigo from generate_series(1, 5);
    exit when not exists (select 1 from public.cliente where codigo_membro = v_codigo);
  end loop;

  if v_cli.id is null then
    insert into public.cliente (estabelecimento_id, nome, telefone) values (v_estab, v_nome, v_tel) returning * into v_cli;
  end if;
  update public.cliente set
    numero_membro = v_numero, codigo_membro = v_codigo, entrou_clube_em = now(),
    origem = v_origem, interesses = v_interesses,
    aniversario_dia = p_dia, aniversario_mes = p_mes,
    consentimento_marketing = consentimento_marketing or v_aceite,
    consentimento_em = case when v_aceite then now() else consentimento_em end,
    consentimento_versao = case when v_aceite then v_versao else consentimento_versao end
  where id = v_cli.id;

  return jsonb_build_object('situacao', 'novo', 'codigo', v_codigo);
end $$;

create or replace function public.clube_registrar_visita(p_origem text)
returns void language sql security definer set search_path = '' as $$
  insert into public.pagina_acesso_log (estabelecimento_id, tipo, botao_tipo)
  select id, 'pageview', 'clube:' || case when p_origem in ('mesa','balcao','caixa','instagram','whatsapp','delivery') then p_origem else 'site' end
  from public.estabelecimento limit 1;
$$;

revoke all on function public.clube_cadastrar(text, text, int, int, text[], text, boolean, text) from public;
revoke all on function public.clube_registrar_visita(text) from public;
grant execute on function public.clube_cadastrar(text, text, int, int, text[], text, boolean, text) to anon, authenticated;
grant execute on function public.clube_registrar_visita(text) to anon, authenticated;
