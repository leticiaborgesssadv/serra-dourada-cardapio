// Pagamentos feitos: cópia dos comprovantes do Notion, trazida pela tarefa diária. Só leitura; não muda as contas a pagar.
import { h } from "https://esm.sh/preact@10.19.6";
import { useState, useEffect } from "https://esm.sh/preact@10.19.6/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import { sb, formatarMoeda, hojeISO, formatarDataHora } from "../lib/supabase.js";

const html = htm.bind(h);
const PESSOAL = "Pessoal / família";
const MESES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const somar = (lista) => lista.reduce((a, p) => a + Math.round(Number(p.valor || 0) * 100), 0) / 100;
const simples = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const conferir = (p) => p.revisar || p.valor === null || (p.categoria === "Outros" && /sem legenda/i.test(p.descricao));
const mesSeguinte = (mes) => { const [a, m] = mes.split("-").map(Number); return m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`; };

export default function Pagamentos() {
  const [mes, setMes] = useState("");
  const [lista, setLista] = useState(null);
  const [lidoEm, setLidoEm] = useState("");
  const [erro, setErro] = useState("");
  const [grupo, setGrupo] = useState("bar");
  const [categoria, setCategoria] = useState("");
  const [busca, setBusca] = useState("");

  // abre no mês do último pagamento, para não começar vazio na virada do mês
  useEffect(() => {
    (async () => {
      const [u, l] = await Promise.all([
        sb.from("pagamento_feito").select("dia").lte("dia", hojeISO()).order("dia", { ascending: false }).limit(1),
        sb.from("pagamento_feito").select("atualizado_em").order("atualizado_em", { ascending: false }).limit(1),
      ]);
      if (u.error || l.error) { setErro("Não foi possível carregar os pagamentos. Recarregue a página."); return; }
      setLidoEm(l.data[0] ? formatarDataHora(l.data[0].atualizado_em) : "");
      setMes((u.data[0] ? u.data[0].dia : hojeISO()).slice(0, 7));
    })();
  }, []);

  useEffect(() => {
    if (!mes) return undefined;
    let vale = true;
    setLista(null); setErro(""); setCategoria("");
    (async () => {
      const tudo = [];
      for (let de = 0; ; de += 1000) {
        const r = await sb.from("pagamento_feito").select("*").gte("dia", `${mes}-01`).lt("dia", `${mesSeguinte(mes)}-01`).order("dia", { ascending: false }).order("notion_id").range(de, de + 999);
        if (!vale) return;
        if (r.error) { setErro("Não foi possível carregar os pagamentos. Recarregue a página."); setLista([]); return; }
        tudo.push(...r.data);
        if (r.data.length < 1000) break;
      }
      setLista(tudo);
    })();
    return () => { vale = false; };
  }, [mes]);

  if (!mes || !lista) return erro ? html`<div class="msg-erro">${erro}</div>` : html`<p class="vazio">Carregando pagamentos…</p>`;

  const grupos = { bar: lista.filter((p) => p.categoria !== PESSOAL), pessoal: lista.filter((p) => p.categoria === PESSOAL), conferir: lista.filter(conferir) };
  const categorias = [...new Set(grupos.bar.map((p) => p.categoria))].map((c) => [c, somar(grupos.bar.filter((p) => p.categoria === c))]).sort((a, b) => b[1] - a[1]);
  const maior = categorias.length ? categorias[0][1] || 1 : 1;
  const visiveis = grupos[grupo].filter((p) => (!categoria || p.categoria === categoria) && (!busca || simples([p.descricao, p.pessoa, p.favorecido].join(" ")).includes(simples(busca))));
  const [ano, m] = mes.split("-");
  const irPara = (g) => { setGrupo(g); setCategoria(""); };

  return html`<div>
    <div style="max-width:250px"><label for="mes-pagamentos">Mês</label><input id="mes-pagamentos" type="month" min="2026-01" value=${mes} onChange=${(e) => e.target.value && setMes(e.target.value)} /></div>
    ${erro && html`<div class="msg-erro" style="margin-bottom:12px">${erro}</div>`}
    ${!erro && html`<div class="card">
      <h3>${MESES[Number(m) - 1]} de ${ano}</h3>
      <div class="meta-numeros">
        <div><small>Pago pelo bar</small><strong>${formatarMoeda(somar(grupos.bar))}</strong></div>
        <div><small>Pessoal e família</small><strong>${formatarMoeda(somar(grupos.pessoal))}</strong></div>
        <div><small>Para conferir</small><strong>${grupos.conferir.length}</strong></div>
      </div>
      <p class="vazio" style="margin:12px 0 0">Vem dos comprovantes do Notion, todo dia às 11h30.${lidoEm ? ` Última leitura: ${lidoEm}.` : ""} Para corrigir um pagamento, corrija no Notion.${mes < "2026-09" ? " Até agosto de 2026 há bem menos comprovantes por mês, então o gasto real pode ter sido maior." : ""}</p>
    </div>`}
    ${!lista.length && !erro && html`<p class="vazio">Nenhum comprovante neste mês ainda.</p>`}
    ${lista.length > 0 && html`
      <div class="card">
        <h3>Para onde foi o dinheiro do bar</h3>
        ${categorias.map(([c, v]) => html`<button type="button" key=${c} class="linha-categoria" aria-pressed=${String(grupo === "bar" && categoria === c)} onClick=${() => { const tirar = grupo === "bar" && categoria === c; setGrupo("bar"); setCategoria(tirar ? "" : c); }}>
          <span>${c}<b>${formatarMoeda(v)}</b></span><i><i style=${`width:${(v / maior) * 100}%`}></i></i></button>`)}
      </div>
      <div class="sub-tabs">${[["bar", "Bar"], ["pessoal", "Pessoal e família"], ["conferir", "Para conferir"]].map(([g, r]) => html`<button type="button" key=${g} class=${"sub-tab" + (grupo === g ? " ativo" : "")} onClick=${() => irPara(g)}>${r} (${grupos[g].length})</button>`)}</div>
      <div class="card">
        <div class="linha-campos">
          <input type="search" aria-label="Buscar fornecedor ou pessoa" placeholder="Buscar fornecedor ou pessoa" value=${busca} onInput=${(e) => setBusca(e.target.value)} />
          ${grupo === "bar" && html`<select aria-label="Categoria" value=${categoria} onChange=${(e) => setCategoria(e.target.value)}><option value="">Todas as categorias</option>${categorias.map(([c]) => html`<option key=${c} value=${c}>${c}</option>`)}</select>`}
        </div>
        <p class="vazio" style="margin:0 0 10px">${visiveis.length} ${visiveis.length === 1 ? "pagamento" : "pagamentos"}, ${formatarMoeda(somar(visiveis))}</p>
        ${visiveis.map((p) => html`<div class="linha-pagamento" key=${p.notion_id}>
          <time datetime=${p.dia}>${p.dia.slice(8)}/${p.dia.slice(5, 7)}</time>
          <div>${p.descricao}<small>${[p.favorecido, p.categoria].filter(Boolean).join(" · ")}</small>${conferir(p) && html`<span class="chip chip-alerta">Conferir</span>`}</div>
          <b>${p.valor === null ? "sem valor" : formatarMoeda(p.valor)}</b></div>`)}
      </div>`}
  </div>`;
}
