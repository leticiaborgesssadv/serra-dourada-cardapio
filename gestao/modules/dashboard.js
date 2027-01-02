import { h } from "https://esm.sh/preact@10.19.6";
import { useState, useEffect, useRef } from "https://esm.sh/preact@10.19.6/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import Chart from "https://esm.sh/chart.js@4.4.4/auto";
import { jsPDF } from "https://esm.sh/jspdf@2.5.1";
import { sb, formatarMoeda, formatarData, diasAte, coletarAlertas } from "../lib/supabase.js";

const html = htm.bind(h);

const NOMES_MES = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
function formatarMesLabel(mesISO) {
  const [ano, mes] = mesISO.split("-");
  return `${NOMES_MES[Number(mes) - 1]}/${ano.slice(2)}`;
}

// Vendas da casa: tabela faturamento_dia, enviada pelo Colibri todo dia às 11h30 (até ontem, sem a taxa de serviço).
const dois = (n) => String(n).padStart(2, "0");
const isoDe = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const totalDia = (v) => Number(v.almoco) + Number(v.noite);
const somar = (lista) => lista.reduce((acc, v) => acc + totalDia(v), 0);
const somarContas = (lista) => lista.reduce((acc, v) => acc + Number(v.contas || 0), 0);
const ticketDe = (lista) => { const comContas = lista.filter((v) => Number(v.contas) > 0); return comContas.length ? somar(comContas) / somarContas(comContas) : 0; };
const mesAnterior = (mes) => { const [a, m] = mes.split("-").map(Number); return isoDe(new Date(a, m - 2, 1)).slice(0, 7); };
const diaBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
async function buscarVendas(desde) {
  let q = sb.from("faturamento_dia").select("dia,almoco,noite,contas").order("dia");
  if (desde) q = q.gte("dia", desde);
  const r = await q;
  if (r.error) throw r.error;
  return r.data || [];
}
// Pagamentos dos comprovantes do Notion (tabela pagamento_feito). O que é pessoal fica separado da conta do bar.
const PESSOAL = "Pessoal / família";
const somarValores = (lista) => lista.reduce((acc, p) => acc + Math.round(Number(p.valor || 0) * 100), 0) / 100;
async function buscarPagamentos(desde, ate) {
  const tudo = [];
  for (let de = 0; ; de += 1000) {
    const r = await sb.from("pagamento_feito").select("dia,categoria,valor").gte("dia", desde).lte("dia", ate).order("notion_id").range(de, de + 999);
    if (r.error) throw r.error;
    tudo.push(...r.data);
    if (r.data.length < 1000) return tudo;
  }
}
function contaDoMes(vendido, pagamentos) {
  const bar = somarValores(pagamentos.filter((p) => p.categoria !== PESSOAL));
  const pessoal = somarValores(pagamentos.filter((p) => p.categoria === PESSOAL));
  return { vendido, bar, pessoal, sobra: vendido - bar, sobraFinal: vendido - bar - pessoal, semValor: pagamentos.filter((p) => p.valor === null).length };
}
async function buscarGarcons(mes) {
  const [v, f] = await Promise.all([
    sb.from("venda_garcom_dia").select("funcionario_id,dia,venda").gte("dia", mes + "-01").lte("dia", mes + "-" + dois(new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0).getDate())),
    sb.from("funcionario").select("id,nome"),
  ]);
  if (v.error || f.error) throw v.error || f.error;
  const nomes = Object.fromEntries(f.data.map((x) => [x.id, x.nome.split(" ")[0]])), por = {};
  v.data.forEach((x) => { const g = (por[x.funcionario_id] = por[x.funcionario_id] || { nome: nomes[x.funcionario_id] || "?", venda: 0, dias: 0 }); g.venda += Number(x.venda); g.dias += 1; });
  return Object.values(por).sort((a, b) => b.venda - a.venda);
}
// Mês atual; nos primeiros dias, antes de chegar a primeira venda, o último mês que tem vendas.
function mesComVenda(vendas) {
  const atual = isoDe(new Date()).slice(0, 7);
  return vendas.some((v) => v.dia.startsWith(atual)) || !vendas.length ? atual : vendas[vendas.length - 1].dia.slice(0, 7);
}
const nomeMes = (mes) => new Date(mes + "-01T12:00:00").toLocaleDateString("pt-BR", { month: "long", year: "numeric" });

function GraficoFaturamentoMensal() {
  const canvasRef = useRef(null);
  const chartRef = useRef(null);
  const [dados, setDados] = useState([]);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    buscarVendas().then((vendas) => {
      const por = {};
      // o primeiro mês só entra se estiver completo, para o gráfico não parecer uma queda
      const parcial = vendas.length && Number(vendas[0].dia.slice(8)) > 5 ? vendas[0].dia.slice(0, 7) : "";
      vendas.forEach((v) => { const m = v.dia.slice(0, 7); por[m] = (por[m] || 0) + totalDia(v); });
      setDados(Object.keys(por).filter((m) => m !== parcial).sort().map((mes) => ({ mes, receita_bruta: por[mes] })));
    }).catch(() => {}).finally(() => setCarregando(false));
  }, []);

  useEffect(() => {
    if (carregando || !canvasRef.current || !dados.length) return;
    if (chartRef.current) chartRef.current.destroy();
    chartRef.current = new Chart(canvasRef.current, {
      type: "bar",
      data: {
        labels: dados.map((d) => formatarMesLabel(d.mes)),
        datasets: [{
          label: "Faturamento",
          data: dados.map((d) => Number(d.receita_bruta)),
          backgroundColor: "#c9a227",
          hoverBackgroundColor: "#e8c766",
          borderRadius: 8,
          maxBarThickness: 110,
        }],
      },
      // valor escrito em cima de cada barra
      plugins: [{ id: "valores", afterDatasetsDraw: (c) => {
        c.ctx.save(); c.ctx.fillStyle = "#f6ead0"; c.ctx.textAlign = "center"; c.ctx.font = "700 15px Figtree, sans-serif";
        c.getDatasetMeta(0).data.forEach((b, i) => c.ctx.fillText((dados[i].receita_bruta / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 0 }) + " mil", b.x, b.y - 9));
        c.ctx.restore();
      } }],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        layout: { padding: { top: 26 } },
        font: { family: "Figtree, sans-serif", size: 14 },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: (ctx) => formatarMoeda(ctx.parsed.y) } },
        },
        scales: {
          y: { display: false, beginAtZero: true },
          x: { ticks: { color: "#cdbb99", font: { family: "Figtree, sans-serif", size: 14 } }, grid: { display: false }, border: { color: "#4a3520" } },
        },
      },
    });
    return () => { if (chartRef.current) { chartRef.current.destroy(); chartRef.current = null; } };
  }, [dados, carregando]);

  return html`
    <div class="card largo">
      <h3>Vendas por mês</h3>
      ${carregando
        ? html`<p class="vazio">Carregando…</p>`
        : !dados.length
          ? html`<p class="vazio">Ainda não há vendas do Colibri no painel.</p>`
          : html`<div style="position:relative; flex:1; min-height: 300px;"><canvas ref=${canvasRef}></canvas></div>`}
    </div>
  `;
}

function Variacao({ atual, anterior, neutra }) {
  if (!anterior) return null;
  const pct = ((atual - anterior) / anterior) * 100;
  const positivo = pct >= 0;
  return html`<span style="font-size:0.95rem; font-weight:700; white-space:nowrap; color: var(${neutra ? "--texto-suave" : positivo ? "--sucesso" : "--erro"}); margin-left:6px;">${positivo ? "▲" : "▼"} ${Math.abs(pct).toFixed(0)}%</span>`;
}

function Secao({ titulo, children }) {
  return html`<div class="card"><h3>${titulo}</h3>${children}</div>`;
}

const DIAS_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

function PainelGarcons() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState(false);

  useEffect(() => {
    (async () => {
      const vendas = await buscarVendas(), mes = mesComVenda(vendas);
      setDados({ vendas, mes, garcons: await buscarGarcons(mes) });
    })().catch(() => setErro(true));
  }, []);

  if (erro) return html`<p class="vazio">Não foi possível carregar as vendas. Tente de novo.</p>`;
  if (!dados) return html`<p class="vazio">Carregando…</p>`;

  const recentes = dados.vendas.slice(-78); // cerca de 3 meses de casa aberta
  const medias = DIAS_SEMANA.map((nome, i) => {
    const dias = recentes.filter((v) => new Date(v.dia + "T12:00:00").getDay() === i);
    return { nome, qtd: dias.length, media: dias.length ? somar(dias) / dias.length : 0 };
  }).filter((d) => d.qtd);
  const maxDia = Math.max(1, ...medias.map((d) => d.media));

  return html`
    <div class="colunas-financeiro">
      <div>
        <h3 class="titulo-lista">Vendas por garçom, ${nomeMes(dados.mes)}</h3>
        <div class="lista-contas">
          ${dados.garcons.map((g, idx) => html`
            <div class="item-conta" key=${g.nome}>
              <div class="item-conta-topo">
                <span class="item-conta-desc">${idx + 1}º: ${g.nome}</span>
                <span class="item-conta-valor">${formatarMoeda(g.venda)}</span>
              </div>
              <div class="item-conta-meta">${g.dias} dia(s) · média de ${formatarMoeda(g.venda / g.dias)} por dia</div>
            </div>
          `)}
          ${!dados.garcons.length && html`<p class="vazio">Ainda não há vendas por garçom neste mês.</p>`}
        </div>
        <p class="desc-form">Taxa, produtos e premiação estão em <a href="#/metas" style="color:var(--dourado-claro)">Metas do mês</a>.</p>
      </div>
      <div>
        <h3 class="titulo-lista">Média de venda por dia da semana</h3>
        <div class="card">
          ${medias.map((d) => html`
            <div class="barra-linha" key=${d.nome}>
              <span class="rotulo">${d.nome}</span>
              <div class="barra"><div class="barra-preenchida" style="width: ${(d.media / maxDia) * 100}%"></div></div>
              <span class="valor">${formatarMoeda(d.media)}</span>
            </div>
          `)}
          <p class="desc-form" style="margin:10px 0 0">Almoço e noite juntos, nos últimos ${recentes.length} dias em que a casa abriu.</p>
        </div>
      </div>
    </div>
  `;
}

function VisaoGeral() {
  const [carregando, setCarregando] = useState(true);
  const [dados, setDados] = useState(null);

  useEffect(() => {
    async function carregar() {
      const hojeIso = isoDe(new Date()), mesAtual = hojeIso.slice(0, 7), mesPassado = mesAnterior(mesAtual);
      const [vendas, contasPagarRes, insumosRes, pagamentos] = await Promise.all([
        buscarVendas(mesPassado + "-01"),
        sb.from("conta_pagar").select("descricao, valor, status, vencimento, pago_em"),
        sb.from("insumo").select("nome, estoque_atual, ponto_reposicao"),
        buscarPagamentos(mesPassado + "-01", hojeIso),
      ]);

      const ultimo = vendas[vendas.length - 1] || null;
      const doMes = vendas.filter((v) => v.dia.startsWith(mesAtual)), doMesPassado = vendas.filter((v) => v.dia.startsWith(mesPassado));
      const faturamentoMes = somar(doMes);
      const ateDia = doMes.length ? doMes[doMes.length - 1].dia.slice(8) : "";
      const mesmoPeriodo = somar(doMesPassado.filter((v) => v.dia.slice(8) <= ateDia));

      // pagamentos a fornecedores, comparados até o mesmo dia do mês passado
      const fornecedores = pagamentos.filter((p) => p.categoria === "Fornecedores");
      const comprasMes = somarValores(fornecedores.filter((p) => p.dia.startsWith(mesAtual)));
      const comprasMesPassado = somarValores(fornecedores.filter((p) => p.dia.startsWith(mesPassado) && p.dia.slice(8) <= hojeIso.slice(8)));

      const contas = contasPagarRes.data || [];
      const abertas = contas.filter((c) => c.status === "a_vencer");
      const vencidas = abertas.filter((c) => diasAte(c.vencimento) < 0);
      const vencendo7 = abertas.filter((c) => { const d = diasAte(c.vencimento); return d >= 0 && d <= 7; });

      const contaMes = contaDoMes(faturamentoMes, pagamentos.filter((p) => p.dia.startsWith(mesAtual)));
      const contaPassado = contaDoMes(somar(doMesPassado), pagamentos.filter((p) => p.dia.startsWith(mesPassado)));

      const insumosBaixos = (insumosRes.data || []).filter((i) => Number(i.estoque_atual) <= Number(i.ponto_reposicao));

      setDados({
        ultimo, faturamentoMes, ateDia, mesmoPeriodo, mesPassado,
        comprasMes, comprasMesPassado, contaMes, contaPassado, emAberto: somarValores(abertas),
        vencidas, vencendo7,
        insumosBaixos,
      });
      setCarregando(false);
    }
    carregar().catch(() => { setDados(null); setCarregando(false); });
  }, []);

  if (carregando) return html`<p class="vazio">Carregando dashboard…</p>`;
  if (!dados) return html`<p class="vazio">Não foi possível carregar o Dashboard. Tente de novo.</p>`;
  const d = dados;

  return html`
    <div class="painel">
      <${Secao} titulo=${d.ultimo ? `Último dia com venda: ${diaBr(d.ultimo.dia)}` : "Último dia com venda"}>
        ${!d.ultimo
          ? html`<p class="vazio">Ainda não há vendas do Colibri no painel.</p>`
          : html`<div class="numero-grande">${formatarMoeda(totalDia(d.ultimo))}</div>
            <div class="numero-legenda">${d.ultimo.contas ? `${d.ultimo.contas} contas, média de ${formatarMoeda(ticketDe([d.ultimo]))}` : "vendidos no dia"}</div>
            <div class="divide" aria-hidden="true"><i style=${`flex:${Number(d.ultimo.almoco)}`}></i><i style=${`flex:${Number(d.ultimo.noite)}`}></i></div>
            <dl class="conta-linhas" style="margin-top:8px">
              <div style="border:0"><dt><i class="ponto-cor" style="background:var(--dourado-claro)"></i>Almoço</dt><dd>${formatarMoeda(d.ultimo.almoco)}</dd></div>
              <div><dt><i class="ponto-cor" style="background:#a5652a"></i>Noite</dt><dd>${formatarMoeda(d.ultimo.noite)}</dd></div>
            </dl>`}
        <p class="desc-form">Chega do Colibri no dia seguinte, às 11h30, sem a taxa de serviço.</p>
      </${Secao}>

      <${Secao} titulo="Este mês">
        <div class="numero-grande">${formatarMoeda(d.faturamentoMes)}<${Variacao} atual=${d.faturamentoMes} anterior=${d.mesmoPeriodo} /></div>
        <div class="numero-legenda">${d.ateDia ? `vendidos até o dia ${d.ateDia}${d.mesmoPeriodo ? ", comparado ao mesmo período do mês passado" : ""}` : "Ainda sem vendas neste mês"}</div>
        <dl class="conta-linhas">
          <div><dt>Pagamentos do bar</dt><dd>${formatarMoeda(d.contaMes.bar)}</dd></div>
          <div><dt>Só fornecedores</dt><dd><${Variacao} atual=${d.comprasMes} anterior=${d.comprasMesPassado} neutra /> ${formatarMoeda(d.comprasMes)}</dd></div>
          ${d.ateDia && html`<div class=${"soma" + (d.contaMes.sobra < 0 ? " negativo" : "")}><dt>Sobra dos pagamentos registrados</dt><dd>${formatarMoeda(d.contaMes.sobra)}</dd></div>`}
        </dl>
        <p class="desc-form">${d.ateDia ? "As vendas vão até ontem e os pagamentos até o último comprovante do Notion." : "A sobra do mês aparece quando chegar a primeira venda."}</p>
      </${Secao}>

      <${Secao} titulo="Precisa de atenção">
        ${!d.vencidas.length && !d.vencendo7.length && !d.insumosBaixos.length && html`<p class="vazio">Nada pendente no momento.</p>`}
        ${d.vencidas.length > 0 && html`<div class="alerta-banner" style="border-color: var(--erro); color: var(--erro); background: rgba(229,72,77,0.1);">${d.vencidas.length} conta(s) vencida(s): ${formatarMoeda(d.vencidas.reduce((a, c) => a + Number(c.valor), 0))}</div>`}
        ${d.vencendo7.length > 0 && html`<div class="alerta-banner">${d.vencendo7.length} conta(s) vencendo nos próximos 7 dias: ${formatarMoeda(d.vencendo7.reduce((a, c) => a + Number(c.valor), 0))}</div>`}
        ${d.vencidas.length + d.vencendo7.length > 0 && html`<dl class="conta-linhas" style="margin-bottom:16px">${[...d.vencidas, ...d.vencendo7].sort((a, b) => a.vencimento.localeCompare(b.vencimento)).slice(0, 4).map((c) => html`<div key=${c.descricao + c.vencimento}><dt>${diaBr(c.vencimento)} ${c.descricao}</dt><dd>${formatarMoeda(c.valor)}</dd></div>`)}</dl><a href="#/financeiro" style="color:var(--dourado-claro); margin-bottom:12px">Ver todas as contas</a>`}
        ${d.insumosBaixos.length > 0 && html`<div class="alerta-banner">${d.insumosBaixos.length} insumo(s) com estoque baixo: ${d.insumosBaixos.map((i) => i.nome).join(", ")}</div>`}
      </${Secao}>

      <${GraficoFaturamentoMensal} />

      <${Secao} titulo=${`Mês passado: ${nomeMes(d.mesPassado)}`}>
        <dl class="conta-linhas">
          <div style="border:0; padding-top:0"><dt>Vendas</dt><dd>${formatarMoeda(d.contaPassado.vendido)}</dd></div>
          <div><dt>Pagamentos do bar</dt><dd>− ${formatarMoeda(d.contaPassado.bar)}</dd></div>
          <div class=${"soma" + (d.contaPassado.sobra < 0 ? " negativo" : "")}><dt>Sobra dos pagamentos registrados</dt><dd>${formatarMoeda(d.contaPassado.sobra)}</dd></div>
          <div><dt>Pessoal e família</dt><dd>− ${formatarMoeda(d.contaPassado.pessoal)}</dd></div>
          <div class=${"soma" + (d.contaPassado.sobraFinal < 0 ? " negativo" : "")}><dt>Sobra depois do pessoal</dt><dd>${formatarMoeda(d.contaPassado.sobraFinal)}</dd></div>
        </dl>
        <div class="alerta-banner" style="margin-top:14px"><strong>A sobra não é o lucro.</strong> É o que foi vendido menos os comprovantes do Notion. Ainda faltam taxas da maquininha e do iFood, débitos automáticos, compras em dinheiro${d.emAberto > 0 ? ` e ${formatarMoeda(d.emAberto)} em contas em aberto` : ""}.${d.contaPassado.semValor ? ` ${d.contaPassado.semValor} comprovante(s) do mês passado estão sem valor.` : ""} <a href="#/financeiro" style="color:inherit">Ver os pagamentos</a></div>
      </${Secao}>
    </div>
  `;
}

function PainelAlertas() {
  const [carregando, setCarregando] = useState(true);
  const [alertas, setAlertas] = useState([]);

  useEffect(() => { coletarAlertas().then((a) => { setAlertas(a); setCarregando(false); }); }, []);

  if (carregando) return html`<p class="vazio">Carregando…</p>`;
  if (!alertas.length) return html`<div class="card"><p class="vazio">Nada precisando de atenção no momento.</p></div>`;

  const vencidos = alertas.filter((a) => a.dias < 0);
  const proximos = alertas.filter((a) => a.dias >= 0);

  return html`
    <div>
      ${vencidos.length > 0 && html`
        <div class="alerta-banner" style="border-color: var(--erro); color: var(--erro); background: rgba(229,72,77,0.1); margin-bottom: 20px;">
          <strong>${vencidos.length} item(ns) vencido(s) ou já no limite.</strong>
        </div>
      `}
      <div class="lista-contas">
        ${alertas.map((a, idx) => html`
          <div class="item-conta" key=${idx}>
            <div class="item-conta-topo">
              <span class="item-conta-desc">${a.texto}</span>
              <span class="chip ${a.dias < 0 ? "chip-erro" : a.dias <= 7 ? "chip-alerta" : "chip-neutro"}">
                ${a.dias < 0 ? `Vencido há ${Math.abs(a.dias)}d` : a.dias === 0 ? "Vence hoje" : `Vence em ${a.dias}d`}
              </span>
            </div>
            <div class="item-conta-meta">${a.categoria}</div>
          </div>
        `)}
      </div>
    </div>
  `;
}

async function gerarRelatorio(periodo) {
  const hoje = new Date(), hojeIso = isoDe(hoje);
  const todas = await buscarVendas(mesAnterior(hojeIso.slice(0, 7)) + "-01");
  let inicio, rotuloPeriodo;
  if (periodo === "ultimo") { inicio = todas.length ? todas[todas.length - 1].dia : hojeIso; rotuloPeriodo = `dia ${diaBr(inicio)}`; }
  else if (periodo === "semana") { inicio = isoDe(new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - hoje.getDay())); rotuloPeriodo = "esta semana"; }
  else if (periodo === "passado") { inicio = mesAnterior(hojeIso.slice(0, 7)) + "-01"; rotuloPeriodo = nomeMes(inicio.slice(0, 7)); }
  else { inicio = hojeIso.slice(0, 7) + "-01"; rotuloPeriodo = "este mês"; }
  const fim = periodo === "ultimo" ? inicio : periodo === "passado" ? isoDe(new Date(hoje.getFullYear(), hoje.getMonth(), 0)) : hojeIso;

  const [pagamentos, alertas] = await Promise.all([
    buscarPagamentos(inicio, fim),
    coletarAlertas(),
  ]);
  const vendas = todas.filter((v) => v.dia >= inicio && v.dia <= fim);
  const vencidos = alertas.filter((a) => a.dias < 0);

  const linhas = [
    `Relatório — Serra Dourada (${rotuloPeriodo})`,
    ``,
    vendas.length ? `Vendas: ${formatarMoeda(somar(vendas))}` : `Ainda não há vendas no período.`,
    ...(vendas.length ? [`Almoço: ${formatarMoeda(vendas.reduce((a, v) => a + Number(v.almoco), 0))}`, `Noite: ${formatarMoeda(vendas.reduce((a, v) => a + Number(v.noite), 0))}`, `Contas: ${somarContas(vendas)}`, `Média por conta: ${formatarMoeda(ticketDe(vendas))}`] : []),
    `Pagamentos do bar no período (comprovantes do Notion): ${formatarMoeda(contaDoMes(0, pagamentos).bar)}`,
    ``,
    vencidos.length ? `Atenção: ${vencidos.length} item(ns) vencido(s) — veja a aba Alertas.` : `Sem pendências vencidas no momento.`,
  ];
  return linhas.join("\n");
}

function PainelRelatorios() {
  const [periodo, setPeriodo] = useState("ultimo");
  const [texto, setTexto] = useState("");
  const [gerando, setGerando] = useState(false);
  const [copiado, setCopiado] = useState(false);

  async function gerar() {
    setGerando(true);
    setCopiado(false);
    const r = await gerarRelatorio(periodo).catch(() => "Não foi possível gerar o relatório. Tente de novo.");
    setTexto(r);
    setGerando(false);
  }
  useEffect(() => { gerar(); }, [periodo]);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
    } catch (e) {}
  }

  function baixarPdf() {
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text("Serra Dourada", 14, 18);
    doc.setFontSize(10);
    doc.setTextColor(120);
    doc.text(`Gerado em ${new Date().toLocaleString("pt-BR")}`, 14, 24);
    doc.setTextColor(0);
    doc.setFontSize(11);
    const linhas = doc.splitTextToSize(texto, 180);
    doc.text(linhas, 14, 34);
    doc.save(`relatorio-serra-dourada-${periodo}.pdf`);
  }

  return html`
    <div class="card">
      <h3>Relatório automático</h3>
      <div class="sub-tabs" style="margin-top: 4px;">
        <button class=${"sub-tab" + (periodo === "ultimo" ? " ativo" : "")} onClick=${() => setPeriodo("ultimo")}>Último dia</button>
        <button class=${"sub-tab" + (periodo === "semana" ? " ativo" : "")} onClick=${() => setPeriodo("semana")}>Esta semana</button>
        <button class=${"sub-tab" + (periodo === "mes" ? " ativo" : "")} onClick=${() => setPeriodo("mes")}>Este mês</button>
        <button class=${"sub-tab" + (periodo === "passado" ? " ativo" : "")} onClick=${() => setPeriodo("passado")}>Mês passado</button>
      </div>
      ${gerando
        ? html`<p class="vazio">Gerando…</p>`
        : html`
          <pre style="white-space: pre-wrap; font-family: inherit; background: var(--fundo-input); border: 1px solid var(--borda); border-radius: 9px; padding: 14px; font-size:0.91rem; line-height: 1.5;">${texto}</pre>
          <div style="display:flex; gap:8px;">
            <button class="botao-secundario" onClick=${copiar}>${copiado ? "Copiado!" : "Copiar texto"}</button>
            <button class="botao-secundario" onClick=${baixarPdf}>Baixar PDF</button>
          </div>
        `}
    </div>
  `;
}

function normalizarTexto(s) {
  return (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();
}

async function responderUltimoDia() {
  const v = (await buscarVendas()).pop();
  if (!v) return "Ainda não há vendas do Colibri no painel.";
  return `As vendas de hoje chegam amanhã às 11h30. O último dia que tenho é ${diaBr(v.dia)}: ${formatarMoeda(totalDia(v))}${v.contas ? `, em ${v.contas} conta(s)` : ""}.`;
}

async function responderFaturamentoMes() {
  const vendas = await buscarVendas(), mes = mesComVenda(vendas), doMes = vendas.filter((v) => v.dia.startsWith(mes));
  if (!doMes.length) return "Ainda não há vendas do Colibri no painel.";
  return `Em ${nomeMes(mes)}, a casa vendeu ${formatarMoeda(somar(doMes))} até o dia ${diaBr(doMes[doMes.length - 1].dia)}.`;
}

async function responderTicketMedio() {
  const vendas = await buscarVendas(), mes = mesComVenda(vendas), media = ticketDe(vendas.filter((v) => v.dia.startsWith(mes)));
  return media ? `Em ${nomeMes(mes)}, a média por conta é ${formatarMoeda(media)}.` : "Ainda não há vendas para calcular o ticket médio.";
}

async function responderContas() {
  const r = await sb.from("conta_pagar").select("descricao, valor, vencimento").eq("status", "a_vencer");
  const contas = (r.data || []).map((c) => ({ ...c, dias: diasAte(c.vencimento) })).sort((a, b) => a.dias - b.dias);
  const vencidas = contas.filter((c) => c.dias < 0);
  const proximos7 = contas.filter((c) => c.dias >= 0 && c.dias <= 7);
  if (!vencidas.length && !proximos7.length) return "Não há contas a pagar vencidas ou vencendo nos próximos 7 dias.";
  const partes = [];
  if (vencidas.length) partes.push(`${vencidas.length} conta(s) vencida(s): ${vencidas.map((c) => c.descricao).join(", ")}.`);
  if (proximos7.length) partes.push(`${proximos7.length} conta(s) vencendo em até 7 dias: ${proximos7.map((c) => c.descricao).join(", ")}.`);
  return partes.join(" ");
}

async function responderEstoque() {
  const r = await sb.from("insumo").select("nome, estoque_atual, ponto_reposicao");
  const baixos = (r.data || []).filter((i) => Number(i.estoque_atual) <= Number(i.ponto_reposicao));
  if (!baixos.length) return "Nenhum insumo está no ou abaixo do ponto de reposição.";
  return `${baixos.length} insumo(s) com estoque baixo: ${baixos.map((i) => i.nome).join(", ")}.`;
}

async function responderGarcom() {
  const mes = mesComVenda(await buscarVendas()), g = await buscarGarcons(mes);
  if (!g.length) return "Ainda não há vendas por garçom neste mês.";
  return `Em ${nomeMes(mes)}: ${g.map((x) => `${x.nome} ${formatarMoeda(x.venda)}`).join(", ")}.`;
}

async function responderProdutoMaisVendido() {
  const mes = mesComVenda(await buscarVendas());
  const r = await sb.from("venda_produto_garcom").select("produto,qtd,valor").eq("mes", mes + "-01");
  if (r.error || !r.data.length) return "Ainda não há vendas por produto neste mês.";
  const por = {};
  r.data.forEach((it) => { const p = (por[it.produto] = por[it.produto] || { qtd: 0, valor: 0 }); p.qtd += Number(it.qtd); p.valor += Number(it.valor); });
  const top = Object.entries(por).sort((a, b) => b[1].valor - a[1].valor).slice(0, 3);
  return `Os que mais venderam com os garçons em ${nomeMes(mes)}: ${top.map(([n, p]) => `${n} (${formatarMoeda(p.valor)})`).join(", ")}.`;
}

async function responderFerias() {
  const [feriasRes, funcRes] = await Promise.all([
    sb.from("funcionario_ferias").select("funcionario_id, limite_para_gozo").neq("status", "gozada"),
    sb.from("funcionario").select("id, nome"),
  ]);
  const nomesPorId = Object.fromEntries((funcRes.data || []).map((f) => [f.id, f.nome]));
  const proximas = (feriasRes.data || [])
    .map((f) => ({ nome: nomesPorId[f.funcionario_id] || "?", dias: diasAte(f.limite_para_gozo) }))
    .filter((f) => f.dias <= 60)
    .sort((a, b) => a.dias - b.dias);
  if (!proximas.length) return "Nenhum funcionário com prazo de férias vencendo nos próximos 60 dias.";
  return proximas.map((f) => `${f.nome} (${f.dias < 0 ? `vencido há ${Math.abs(f.dias)}d` : `${f.dias}d`})`).join(", ") + ".";
}

const INTENCOES = [
  { chaves: ["produto mais vendido", "prato mais vendido", "mais vendido"], responder: responderProdutoMaisVendido },
  { chaves: ["faturamento hoje", "vendemos hoje", "vendeu hoje", "ontem", "ultimo dia"], responder: responderUltimoDia },
  { chaves: ["faturamento", "vendemos", "vendas do mes", "vendas no mes"], responder: responderFaturamentoMes },
  { chaves: ["ticket medio"], responder: responderTicketMedio },
  { chaves: ["conta", "pagar", "vencendo", "vencimento"], responder: responderContas },
  { chaves: ["estoque", "insumo", "acabando", "reposicao"], responder: responderEstoque },
  { chaves: ["garcom", "garcons", "quem vende", "melhor vendedor"], responder: responderGarcom },
  { chaves: ["ferias"], responder: responderFerias },
];

async function responderPergunta(pergunta) {
  const normalizada = normalizarTexto(pergunta);
  const intencao = INTENCOES.find((i) => i.chaves.some((c) => normalizada.includes(c)));
  if (!intencao) {
    return "Não entendi a pergunta. Tente perguntar sobre: faturamento, ticket médio, contas a pagar, estoque, garçons, produto mais vendido ou férias.";
  }
  return intencao.responder();
}

function PainelPergunte() {
  const [pergunta, setPergunta] = useState("");
  const [historico, setHistorico] = useState([]);
  const [perguntando, setPerguntando] = useState(false);

  async function perguntar(ev) {
    ev.preventDefault();
    if (!pergunta.trim()) return;
    const p = pergunta.trim();
    setPergunta("");
    setPerguntando(true);
    const resposta = await responderPergunta(p).catch(() => "Não consegui consultar agora. Tente de novo.");
    setHistorico((h) => [...h, { pergunta: p, resposta }]);
    setPerguntando(false);
  }

  const SUGESTOES = ["Quanto vendemos no mês?", "Tem conta vencendo?", "Como está o estoque?", "Quem vende mais?", "Tem férias vencendo?"];

  return html`
    <div class="card">
      <h3>Pergunte ao Serra Dourada</h3>
      <p class="desc-form">Respostas calculadas na hora, direto dos seus dados — sem inventar números. Pergunte sobre faturamento, contas, estoque, garçons, produtos ou férias.</p>
      <div class="lista-contas" style="margin-bottom: 14px; max-height: 340px; overflow-y: auto;">
        ${historico.map((h, idx) => html`
          <div key=${idx}>
            <div class="item-conta" style="background: transparent; border-style: dashed;"><strong>${h.pergunta}</strong></div>
            <div class="item-conta">${h.resposta}</div>
          </div>
        `)}
        ${!historico.length && html`<p class="vazio">Nenhuma pergunta ainda. Experimente uma das sugestões abaixo.</p>`}
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap; margin-bottom: 14px;">
        ${SUGESTOES.map((s) => html`<button class="botao-secundario-pequeno" onClick=${() => setPergunta(s)}>${s}</button>`)}
      </div>
      <form onSubmit=${perguntar} style="display:flex; gap:8px;">
        <input type="text" style="margin-bottom:0;" value=${pergunta} onInput=${(e) => setPergunta(e.target.value)} placeholder="Digite sua pergunta…" />
        <button class="botao" type="submit" disabled=${perguntando} style="width:auto; white-space:nowrap;">${perguntando ? "…" : "Perguntar"}</button>
      </form>
    </div>
  `;
}

export default function Dashboard() {
  const [aba, setAba] = useState("visao-geral");
  return html`
    <div>
      <h2>Dashboard</h2>
      <div class="sub-tabs">
        <button class=${"sub-tab" + (aba === "visao-geral" ? " ativo" : "")} onClick=${() => setAba("visao-geral")}>Visão geral</button>
        <button class=${"sub-tab" + (aba === "garcons" ? " ativo" : "")} onClick=${() => setAba("garcons")}>Garçons e dias</button>
        <button class=${"sub-tab" + (aba === "alertas" ? " ativo" : "")} onClick=${() => setAba("alertas")}>Alertas</button>
        <button class=${"sub-tab" + (aba === "relatorios" ? " ativo" : "")} onClick=${() => setAba("relatorios")}>Relatórios</button>
        <button class=${"sub-tab" + (aba === "pergunte" ? " ativo" : "")} onClick=${() => setAba("pergunte")}>Pergunte ao Serra Dourada</button>
      </div>
      ${aba === "visao-geral" && html`<${VisaoGeral} />`}
      ${aba === "garcons" && html`<${PainelGarcons} />`}
      ${aba === "alertas" && html`<${PainelAlertas} />`}
      ${aba === "relatorios" && html`<${PainelRelatorios} />`}
      ${aba === "pergunte" && html`<${PainelPergunte} />`}
    </div>
  `;
}
