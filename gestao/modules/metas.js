import { h } from "https://esm.sh/preact@10.19.6";
import { useState, useEffect } from "https://esm.sh/preact@10.19.6/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import { sb, getEstabelecimentoId, formatarMoeda } from "../lib/supabase.js";

const html = htm.bind(h);

const CATEGORIAS = [
  "Fornecedores", "Folha", "Encargos", "Aluguel", "Energia", "Água", "Gás",
  "Sistemas", "Contabilidade", "Marketing", "Manutenção", "Limpeza",
  "Administrativo", "Taxas de cartão", "Delivery", "Impostos", "Outras despesas",
];

function primeiroDiaMesISO() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`;
}
function nomeMesAtual() {
  return new Date().toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
}

const dois = (n) => String(n).padStart(2, "0");
const isoDe = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const nomeMes = (mes) => new Date(mes + "-01T12:00:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
const outroMes = (mes, n) => { const d = new Date(mes + "-01T12:00:00"); d.setMonth(d.getMonth() + n); return isoDe(d).slice(0, 7); };
// Dias em que a casa abre: segunda a sábado, menos Natal e Ano-Novo.
function diasAbertos(mes, depoisDe) {
  const [a, m] = mes.split("-").map(Number), lista = [];
  for (let i = 1; i <= new Date(a, m, 0).getDate(); i++) {
    const dia = `${mes}-${dois(i)}`;
    if (new Date(a, m - 1, i).getDay() !== 0 && !["12-25", "01-01"].includes(dia.slice(5)) && (!depoisDe || dia > depoisDe)) lista.push(dia);
  }
  return lista;
}

export function calcularMes(mes, vendas, meta) {
  const doMes = vendas.filter((v) => v.dia.startsWith(mes)).sort((a, b) => (a.dia < b.dia ? -1 : 1));
  const almoco = doMes.reduce((s, v) => s + Number(v.almoco), 0), noite = doMes.reduce((s, v) => s + Number(v.noite), 0);
  const total = almoco + noite, ultimo = doMes.length ? doMes[doMes.length - 1].dia : "";
  const restantes = diasAbertos(mes, ultimo).length, media = doMes.length ? total / doMes.length : 0;
  const falta = meta ? Math.max(0, meta - total) : null;
  return { doMes, almoco, noite, total, ultimo, restantes, media, falta, projecao: total + media * restantes, porDia: falta && restantes ? falta / restantes : 0 };
}

// Meta do bar: só a noite, sem o almoço. Vale a maior faixa de prêmio atingida.
export function calcularBar(mes, vendas, linha) {
  const meta = linha ? Number(linha.meta_bar || 0) : 0;
  if (!meta) return null;
  const r = calcularMes(mes, vendas);
  const noites = diasAbertos(mes, r.ultimo).filter((d) => !["12-24", "12-31"].includes(d.slice(5))).length;
  const faixas = [...(linha.faixas_bar || [])].sort((a, b) => a.de - b.de);
  const atual = faixas.filter((f) => r.noite >= f.de).pop() || null;
  const proxima = faixas.find((f) => f.de > r.noite) || null;
  return { meta, noite: r.noite, ultimo: r.ultimo, noites, faixas, atual, proxima, falta: Math.max(0, meta - r.noite) };
}

function CartaoBar({ bar }) {
  const pct = (bar.noite / bar.meta) * 100, mil = (n) => formatarMoeda(n).replace(",00", "");
  const alvo = bar.falta > 0 ? bar.falta : bar.proxima ? bar.proxima.de - bar.noite : 0;
  return html`<div class="card">
    <h3>Meta do bar (noite, sem o almoço)</h3>
    <div class="meta-numeros">
      <div><small>Vendido à noite</small><strong>${formatarMoeda(bar.noite)}</strong></div>
      <div><small>Meta</small><strong>${formatarMoeda(bar.meta)}</strong></div>
      <div><small>${bar.falta > 0 ? "Falta" : "Passou da meta em"}</small><strong class=${bar.falta > 0 ? "" : "valor-destaque"}>${formatarMoeda(Math.abs(bar.meta - bar.noite))}</strong></div>
    </div>
    <div class="barra-linha" style="margin:14px 0 6px"><div class="barra" style="height:22px"><div class="barra-preenchida" style=${`width:${Math.min(100, pct)}%`}></div></div><span class="valor" style="width:52px;font-weight:700">${Math.floor(pct)}%</span></div>
    <p class="desc-form" style="margin:10px 0 12px;font-size:0.84rem;line-height:1.55">
      ${bar.falta <= 0 && html`<b style="color:var(--sucesso)">Meta batida.</b> `}
      ${bar.falta <= 0 && bar.proxima && html`Para a próxima faixa de prêmio faltam ${formatarMoeda(alvo)}. `}
      ${alvo > 0 && (bar.noites > 0 ? html`Dá ${formatarMoeda(alvo / bar.noites)} por noite, em ${bar.noites} ${bar.noites === 1 ? "noite" : "noites"}. ` : "Não há mais noites abertas neste mês. ")}
      ${bar.ultimo ? `Vendas até ${bar.ultimo.slice(8)}/${bar.ultimo.slice(5, 7)}, sem a taxa de serviço.` : "Ainda não há vendas neste mês."}
    </p>
    ${bar.faixas.length > 0 && html`<div class="tabela-preview-wrap"><table class="tabela-preview"><thead><tr><th>Venda do bar</th><th>1º lugar</th><th>2º lugar</th><th>3º lugar</th></tr></thead>
      <tbody>${bar.faixas.map((f, i) => { const fim = bar.faixas[i + 1], agora = f === bar.atual; return html`<tr key=${f.de} style=${agora ? "background:rgba(201,162,39,0.2);font-weight:700" : ""}>
        <td>${!f.de ? `Abaixo de ${mil(fim.de)}` : fim ? `De ${mil(f.de)} até menos de ${mil(fim.de)}` : `${mil(f.de)} ou mais`}${agora ? " (faixa atual)" : ""}</td>${f.premios.map((p) => html`<td>${formatarMoeda(p)}</td>`)}</tr>`; })}</tbody></table></div>`}
  </div>`;
}

// Vendas de cada garçom, do relatório "Serviço por funcionário" do Colibri.
function VendasGarcom({ mes, garcons, nomes }) {
  const doMes = garcons.filter((g) => g.dia.startsWith(mes));
  if (!doMes.length) return null;
  const linhas = [...new Set(doMes.map((g) => g.funcionario_id))].map((id) => {
    const meus = doMes.filter((g) => g.funcionario_id === id), soma = (k) => meus.reduce((s, g) => s + Number(g[k]), 0);
    return { id, nome: nomes[id] || "?", dias: meus.length, venda: soma("venda"), calculado: soma("servico_calculado"), recebido: soma("servico_recebido") };
  }).sort((a, b) => b.venda - a.venda);
  const ultimo = doMes.reduce((m, g) => (g.dia > m ? g.dia : m), "");
  return html`<div class="card"><h3>Vendas por garçom</h3>
    <div class="tabela-preview-wrap"><table class="tabela-preview"><thead><tr><th>Garçom</th><th>Vendeu</th><th>Dias</th><th>Média por dia</th><th>Serviço recebido</th><th>Aproveitamento</th></tr></thead>
      <tbody>${linhas.map((l) => html`<tr key=${l.id}><td><b>${l.nome}</b></td><td>${formatarMoeda(l.venda)}</td><td>${l.dias}</td><td>${formatarMoeda(l.venda / l.dias)}</td><td>${formatarMoeda(l.recebido)}</td><td>${l.calculado ? ((l.recebido / l.calculado) * 100).toFixed(1).replace(".", ",") + "%" : "—"}</td></tr>`)}
        <tr><td><b>Total</b></td><td><b>${formatarMoeda(linhas.reduce((s, l) => s + l.venda, 0))}</b></td><td></td><td></td><td><b>${formatarMoeda(linhas.reduce((s, l) => s + l.recebido, 0))}</b></td><td></td></tr></tbody></table></div>
    <p class="desc-form" style="margin:10px 0 0;font-size:0.8rem;line-height:1.5">Vendas até ${ultimo.slice(8)}/${ultimo.slice(5, 7)}. Esta ordem é só por venda. A classificação do prêmio usa os seis critérios do regulamento e é decidida pela gestão.</p>
  </div>`;
}

// Produtos por garçom, do relatório "Vendas por funcionários" do Colibri.
const GRUPOS = ["Completões", "Panelinhas", "Chapas", "Cortes nobres", "Porções"];
function ProdutosGarcom({ mes, nomes }) {
  const [itens, setItens] = useState(null);
  const [erro, setErro] = useState(false);
  const [quem, setQuem] = useState("");
  const [busca, setBusca] = useState("");
  useEffect(() => {
    let vale = true;
    setItens(null); setErro(false);
    sb.from("venda_produto_garcom").select("funcionario_id,produto,grupo,qtd,valor").eq("mes", mes + "-01").then((r) => { if (vale) { setErro(!!r.error); setItens(r.data || []); } });
    return () => { vale = false; };
  }, [mes]);
  if (erro) return html`<div class="msg-erro" style="margin-bottom:12px">Não foi possível carregar os produtos por garçom.</div>`;
  if (!itens || !itens.length) return null;
  const soma = (l) => l.reduce((s, i) => s + Number(i.valor), 0);
  const garcons = [...new Set(itens.map((i) => i.funcionario_id))].map((id) => ({ id, nome: nomes[id] || "?", itens: itens.filter((i) => i.funcionario_id === id) }))
    .map((g) => ({ ...g, total: soma(g.itens), estrategico: soma(g.itens.filter((i) => i.grupo)) })).sort((a, b) => b.estrategico - a.estrategico);
  const limpo = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const produtos = {};
  itens.filter((i) => (!quem || i.funcionario_id === quem) && limpo(i.produto).includes(limpo(busca.trim()))).forEach((i) => { const p = (produtos[i.produto] = produtos[i.produto] || { nome: i.produto, qtd: 0, valor: 0 }); p.qtd += Number(i.qtd); p.valor += Number(i.valor); });
  const lista = Object.values(produtos).sort((a, b) => b.valor - a.valor);
  const num = (n) => n.toLocaleString("pt-BR", { maximumFractionDigits: 1 });
  return html`<div>
    <div class="card"><h3>Vendas estratégicas por garçom</h3>
      <div class="tabela-preview-wrap"><table class="tabela-preview"><thead><tr><th>Produtos</th>${garcons.map((g) => html`<th key=${g.id}>${g.nome}</th>`)}</tr></thead>
        <tbody>${GRUPOS.map((n) => html`<tr key=${n}><td>${n}</td>${garcons.map((g) => { const l = g.itens.filter((i) => i.grupo === n); return html`<td>${formatarMoeda(soma(l))} <span style="color:var(--texto-suave)">(${num(l.reduce((s, i) => s + Number(i.qtd), 0))})</span></td>`; })}</tr>`)}
          <tr><td><b>Total</b></td>${garcons.map((g) => html`<td><b>${formatarMoeda(g.estrategico)}</b></td>`)}</tr>
          <tr><td>Parte da venda</td>${garcons.map((g) => html`<td>${num((g.estrategico / g.total) * 100)}%</td>`)}</tr></tbody></table></div>
      <p class="desc-form" style="margin:10px 0 0;font-size:0.8rem;line-height:1.5">Entre parênteses, a quantidade vendida. Cortes nobres são os espetos de picanha e filé mignon.</p>
    </div>
    <div class="card"><h3>Produtos mais vendidos</h3>
      <div class="linha-campos duas"><div><label>Garçom</label><select value=${quem} onChange=${(e) => setQuem(e.target.value)}><option value="">Todos</option>${garcons.map((g) => html`<option value=${g.id}>${g.nome}</option>`)}</select></div>
        <div><label>Buscar produto</label><input type="text" value=${busca} onInput=${(e) => setBusca(e.target.value)} /></div></div>
      ${!lista.length && html`<p class="vazio">Nenhum produto encontrado.</p>`}
      ${lista.length > 0 && html`<div class="tabela-preview-wrap"><table class="tabela-preview"><thead><tr><th>Produto</th><th>Quantidade</th><th>Vendeu</th></tr></thead>
        <tbody>${lista.slice(0, 15).map((p) => html`<tr key=${p.nome}><td>${p.nome}</td><td>${num(p.qtd)}</td><td>${formatarMoeda(p.valor)}</td></tr>`)}</tbody></table></div>`}
      ${lista.length > 15 && html`<p class="desc-form" style="margin:10px 0 0;font-size:0.8rem">Mostrando 15 de ${lista.length}. Use a busca para achar os outros.</p>`}
    </div>
  </div>`;
}

function PainelMeta() {
  const mesHoje = isoDe(new Date()).slice(0, 7);
  const [mes, setMes] = useState(mesHoje);
  const [dados, setDados] = useState(null);
  const [valorMeta, setValorMeta] = useState("");
  const [venda, setVenda] = useState({ dia: isoDe(new Date()), almoco: "", noite: "" });
  const [erro, setErro] = useState("");
  const [ok, setOk] = useState("");

  async function carregar() {
    const [m, v, g, f] = await Promise.all([
      sb.from("meta_faturamento").select("mes,valor_meta,meta_bar,faixas_bar"),
      sb.from("faturamento_dia").select("dia,almoco,noite,contas").gte("dia", outroMes(mesHoje, -13) + "-01").order("dia"),
      sb.from("venda_garcom_dia").select("*").gte("dia", outroMes(mesHoje, -5) + "-01").order("dia"),
      sb.from("funcionario").select("id,nome"),
    ]);
    if (m.error || v.error || g.error || f.error) { setErro("Não foi possível carregar as metas. Tente de novo."); return; }
    setDados({ metas: Object.fromEntries(m.data.map((x) => [x.mes.slice(0, 7), Number(x.valor_meta)])), linhas: m.data, vendas: v.data, garcons: g.data, nomes: Object.fromEntries(f.data.map((x) => [x.id, x.nome.split(" ")[0]])) });
  }
  useEffect(() => { carregar(); }, []);
  useEffect(() => { if (dados) setValorMeta(dados.metas[mes] || ""); }, [dados, mes]);

  async function repetirMetaBar(linha) {
    setErro(""); setOk("");
    try {
      const r = await sb.from("meta_faturamento").upsert({ estabelecimento_id: await getEstabelecimentoId(), mes: mes + "-01", meta_bar: linha.meta_bar, faixas_bar: linha.faixas_bar }, { onConflict: "estabelecimento_id,mes" });
      if (r.error) throw r.error;
      setOk("Meta do bar salva."); carregar();
    } catch (e) { setErro("Não foi possível salvar a meta do bar. Tente de novo."); }
  }
  async function salvarMeta(ev) {
    ev.preventDefault(); setErro(""); setOk("");
    if (!(Number(valorMeta) > 0)) { setErro("Informe um valor de meta maior que zero."); return; }
    try {
      const r = await sb.from("meta_faturamento").upsert({ estabelecimento_id: await getEstabelecimentoId(), mes: mes + "-01", valor_meta: Number(valorMeta) }, { onConflict: "estabelecimento_id,mes" });
      if (r.error) throw r.error;
      setOk("Meta salva."); carregar();
    } catch (e) { setErro("Não foi possível salvar a meta. Tente de novo."); }
  }
  async function salvarVenda(ev) {
    ev.preventDefault(); setErro(""); setOk("");
    if (!venda.dia || (venda.almoco === "" && venda.noite === "")) { setErro("Informe o dia e o valor do almoço ou da noite."); return; }
    if (dados.vendas.some((v) => v.dia === venda.dia) && !confirm("Esse dia já tem venda lançada. Trocar pelos novos valores?")) return;
    try {
      const r = await sb.from("faturamento_dia").upsert({ estabelecimento_id: await getEstabelecimentoId(), dia: venda.dia, almoco: Number(venda.almoco || 0), noite: Number(venda.noite || 0), contas: null, fonte: "manual", atualizado_em: new Date().toISOString() }, { onConflict: "estabelecimento_id,dia" });
      if (r.error) throw r.error;
      setOk("Venda do dia salva."); setVenda({ ...venda, almoco: "", noite: "" }); carregar();
    } catch (e) { setErro("Não foi possível salvar a venda. Tente de novo."); }
  }

  if (!dados) return erro ? html`<div class="msg-erro">${erro}</div>` : html`<p class="vazio">Carregando…</p>`;
  const meta = dados.metas[mes] || 0, r = calcularMes(mes, dados.vendas, meta);
  const mesesComVenda = [...new Set(dados.vendas.map((v) => v.dia.slice(0, 7)))];
  const anteriores = mesesComVenda.filter((m) => m < mes && dados.vendas.filter((v) => v.dia.startsWith(m)).length >= 20).slice(-3).map((m) => ({ m, total: calcularMes(m, dados.vendas).total }));
  const base = anteriores.length ? anteriores[anteriores.length - 1] : null;
  const arred = (n) => Math.round(n / 1000) * 1000;
  const sugestoes = base ? [["Igual ao mês anterior", arred(base.total)], ["5% acima", arred(base.total * 1.05)], ["10% acima", arred(base.total * 1.1)]] : [];
  const meses = [...new Set([...mesesComVenda.slice(-5), mesHoje, outroMes(mesHoje, 1)])].sort();
  const pct = meta ? (r.total / meta) * 100 : 0;
  const bar = calcularBar(mes, dados.vendas, dados.linhas.find((l) => l.mes.startsWith(mes)));
  const barAnterior = dados.linhas.filter((l) => l.meta_bar && l.mes.slice(0, 7) < mes).sort((a, b) => (a.mes < b.mes ? 1 : -1))[0];
  const topo = Math.max(1, ...r.doMes.map((v) => Number(v.almoco) + Number(v.noite)));

  return html`<div>
    <div class="sub-tabs" style="flex-wrap:wrap">${meses.map((m) => html`<button key=${m} class=${"sub-tab" + (m === mes ? " ativo" : "")} onClick=${() => { setMes(m); setOk(""); setErro(""); }}>${nomeMes(m)}</button>`)}</div>
    ${erro && html`<div class="msg-erro" style="margin-bottom:12px">${erro}</div>`}
    ${ok && html`<div style="color:var(--sucesso);margin-bottom:12px;font-size:0.86rem">${ok}</div>`}
    ${bar && html`<${CartaoBar} bar=${bar} />`}
    <${VendasGarcom} mes=${mes} garcons=${dados.garcons} nomes=${dados.nomes} />
    <${ProdutosGarcom} mes=${mes} nomes=${dados.nomes} />
    ${!bar && barAnterior && mes >= mesHoje && html`<div class="card"><h3>Meta do bar</h3><p class="desc-form" style="margin-top:0">Ainda sem meta do bar neste mês.</p>
      <button class="botao-pequeno" type="button" onClick=${() => repetirMetaBar(barAnterior)}>Repetir a de ${nomeMes(barAnterior.mes.slice(0, 7))}: ${formatarMoeda(barAnterior.meta_bar)}</button></div>`}
    <div class="card">
      <h3>Casa toda (almoço e noite)</h3>
      <div class="meta-numeros">
        <div><small>Vendido</small><strong>${formatarMoeda(r.total)}</strong></div>
        <div><small>Meta</small><strong>${meta ? formatarMoeda(meta) : "não definida"}</strong></div>
        <div><small>${meta && r.total >= meta ? "Passou da meta em" : "Falta"}</small><strong class=${meta && r.total >= meta ? "valor-destaque" : ""}>${meta ? formatarMoeda(Math.abs(meta - r.total)) : "—"}</strong></div>
      </div>
      ${meta > 0 && html`<div class="barra-linha" style="margin:14px 0 6px"><div class="barra" style="height:22px"><div class="barra-preenchida" style=${`width:${Math.min(100, pct)}%`}></div></div><span class="valor" style="width:52px;font-weight:700">${Math.floor(pct)}%</span></div>`}
      <p class="desc-form" style="margin:10px 0 0;font-size:0.84rem;line-height:1.55">
        ${meta > 0 && r.falta > 0 && r.restantes > 0 && html`Para bater a meta, precisa vender <b style="color:var(--dourado-claro)">${formatarMoeda(r.porDia)}</b>${r.restantes === 1 ? " no único dia aberto que resta. " : ` por dia nos ${r.restantes} dias abertos que restam. `}`}
        ${r.doMes.length > 0 && html`A média foi de ${formatarMoeda(r.media)} por dia aberto. `}
        ${r.doMes.length > 0 && r.restantes > 0 && html`Nesse ritmo, o mês fecha em ${formatarMoeda(r.projecao)}. `}
        ${r.ultimo ? `Vendas até ${r.ultimo.slice(8)}/${r.ultimo.slice(5, 7)}, sem a taxa de serviço.` : "Ainda não há vendas neste mês."}
      </p>
    </div>
    <div class="colunas-financeiro">
      <form class="card" onSubmit=${salvarMeta}>
        <h3>${meta ? "Mudar" : "Definir"} a meta da casa toda</h3>
        <label>Valor da meta (R$)</label>
        <input type="number" step="0.01" min="1" value=${valorMeta} onInput=${(e) => setValorMeta(e.target.value)} />
        ${sugestoes.length > 0 && html`<p class="desc-form" style="margin:0 0 8px">Referência: ${nomeMes(base.m)}, ${formatarMoeda(base.total)}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px">${sugestoes.map(([t, v]) => html`<button type="button" class="botao-pequeno" key=${t} onClick=${() => setValorMeta(v)}>${t}: ${formatarMoeda(v).replace(",00", "")}</button>`)}</div>`}
        <button class="botao" type="submit">Salvar meta</button>
      </form>
      <div class="card">
        <h3>Almoço e noite</h3>
        <div class="toggle-linha"><span>Almoço</span><b>${formatarMoeda(r.almoco)}</b></div>
        <div class="toggle-linha"><span>Noite</span><b>${formatarMoeda(r.noite)}</b></div>
        ${anteriores.length > 0 && html`<h3 style="margin-top:16px">Meses anteriores</h3>${[...anteriores].reverse().map((a) => html`<div class="toggle-linha" key=${a.m}><span>${nomeMes(a.m)}</span><span>${formatarMoeda(a.total)}</span></div>`)}`}
      </div>
    </div>
    ${r.doMes.length > 0 && html`<div class="card"><h3>Venda por dia</h3>
      ${[...r.doMes].reverse().map((v) => { const t = Number(v.almoco) + Number(v.noite); return html`<div class="barra-linha" key=${v.dia}>
        <span class="rotulo" style="width:74px">${v.dia.slice(8)}/${v.dia.slice(5, 7)} ${["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][new Date(v.dia + "T12:00:00").getDay()]}</span>
        <div class="barra" title=${`Almoço ${formatarMoeda(v.almoco)}, noite ${formatarMoeda(v.noite)}`}><div class="barra-preenchida" style=${`width:${(t / topo) * 100}%`}></div></div>
        <span class="valor">${formatarMoeda(t)}</span></div>`; })}
    </div>`}
    <form class="card" onSubmit=${salvarVenda}>
      <h3>Lançar a venda de um dia</h3>
      <p class="desc-form" style="margin-top:0">Use o fechamento do Colibri, sem a taxa de serviço.</p>
      <div class="linha-campos">
        <div><label>Dia</label><input type="date" max=${isoDe(new Date())} value=${venda.dia} onInput=${(e) => setVenda({ ...venda, dia: e.target.value })} /></div>
        <div><label>Almoço (R$)</label><input type="number" step="0.01" min="0" value=${venda.almoco} onInput=${(e) => setVenda({ ...venda, almoco: e.target.value })} /></div>
        <div><label>Noite (R$)</label><input type="number" step="0.01" min="0" value=${venda.noite} onInput=${(e) => setVenda({ ...venda, noite: e.target.value })} /></div>
      </div>
      <button class="botao" type="submit">Salvar venda do dia</button>
    </form>
  </div>`;
}

function PainelOrcamento() {
  const [orcamentos, setOrcamentos] = useState([]);
  const [realizado, setRealizado] = useState({});
  const [carregando, setCarregando] = useState(true);
  const [categoria, setCategoria] = useState(CATEGORIAS[0]);
  const [valorOrcado, setValorOrcado] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState("");

  async function carregar() {
    const mes = primeiroDiaMesISO();
    const [orcRes, contasRes] = await Promise.all([
      sb.from("orcamento_categoria").select("*").eq("mes", mes),
      sb.from("conta_pagar").select("categoria, valor, status, pago_em").gte("emissao", mes),
    ]);
    setOrcamentos(orcRes.data || []);
    const porCategoria = {};
    (contasRes.data || []).forEach((c) => {
      porCategoria[c.categoria] = (porCategoria[c.categoria] || 0) + Number(c.valor);
    });
    setRealizado(porCategoria);
    setCarregando(false);
  }
  useEffect(() => { carregar(); }, []);

  async function salvar(ev) {
    ev.preventDefault();
    setErro("");
    if (!valorOrcado || Number(valorOrcado) < 0) { setErro("Informe um valor de orçamento."); return; }
    setSalvando(true);
    try {
      const estabelecimento_id = await getEstabelecimentoId();
      const r = await sb.from("orcamento_categoria").upsert(
        { estabelecimento_id, mes: primeiroDiaMesISO(), categoria, valor_orcado: Number(valorOrcado) },
        { onConflict: "estabelecimento_id,mes,categoria" }
      );
      if (r.error) { setErro("Não foi possível salvar: " + r.error.message); return; }
      setValorOrcado("");
      carregar();
    } catch (e) { setErro("Erro de conexão."); }
    finally { setSalvando(false); }
  }

  if (carregando) return html`<p class="vazio">Carregando…</p>`;

  const orcadoPorCategoria = Object.fromEntries(orcamentos.map((o) => [o.categoria, Number(o.valor_orcado)]));
  const categoriasComDado = Array.from(new Set([...Object.keys(orcadoPorCategoria), ...Object.keys(realizado)]));

  return html`
    <div class="colunas-financeiro">
      <div>
        <form class="card" onSubmit=${salvar}>
          <h3>Orçar categoria — ${nomeMesAtual()}</h3>
          <label>Categoria</label>
          <select value=${categoria} onChange=${(e) => setCategoria(e.target.value)}>${CATEGORIAS.map((c) => html`<option value=${c}>${c}</option>`)}</select>
          <label>Valor orçado (R$)</label>
          <input type="number" step="0.01" min="0" value=${valorOrcado} onInput=${(e) => setValorOrcado(e.target.value)} />
          <button class="botao" type="submit" disabled=${salvando}>${salvando ? "Salvando…" : "Salvar orçamento"}</button>
          ${erro && html`<div class="msg-erro">${erro}</div>`}
        </form>
      </div>
      <div>
        <h3 class="titulo-lista">Orçado × Realizado</h3>
        ${!categoriasComDado.length && html`<p class="vazio">Nenhum orçamento definido ainda.</p>`}
        ${categoriasComDado.map((cat) => {
          const orcado = orcadoPorCategoria[cat] || 0;
          const gasto = realizado[cat] || 0;
          const pct = orcado > 0 ? Math.min(100, (gasto / orcado) * 100) : (gasto > 0 ? 100 : 0);
          const estourou = orcado > 0 && gasto > orcado;
          return html`
            <div class="card" key=${cat} style="padding: 12px 16px;">
              <div class="item-conta-topo">
                <span class="item-conta-desc">${cat}</span>
                <span class="${estourou ? "chip chip-erro" : "chip chip-neutro"}">${formatarMoeda(gasto)} / ${orcado > 0 ? formatarMoeda(orcado) : "sem orçamento"}</span>
              </div>
              ${orcado > 0 && html`
                <div class="barra-linha" style="margin-top: 8px;">
                  <span class="rotulo"></span>
                  <div class="barra"><div class="barra-preenchida" style="width: ${pct}%; ${estourou ? "background: var(--erro);" : ""}"></div></div>
                  <span class="valor">${pct.toFixed(0)}%</span>
                </div>
              `}
            </div>
          `;
        })}
      </div>
    </div>
  `;
}

export default function Metas() {
  const [aba, setAba] = useState("meta");
  return html`
    <div>
      <h2>Metas do mês</h2>
      <div class="sub-tabs">
        <button class=${"sub-tab" + (aba === "meta" ? " ativo" : "")} onClick=${() => setAba("meta")}>Vendas e meta</button>
        <button class=${"sub-tab" + (aba === "orcamento" ? " ativo" : "")} onClick=${() => setAba("orcamento")}>Orçamento</button>
      </div>
      ${aba === "meta" ? html`<${PainelMeta} />` : html`<${PainelOrcamento} />`}
    </div>
  `;
}
