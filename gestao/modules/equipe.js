// Escala da semana e ponto da equipe (cópia das batidas do aparelho Control iD).
import { h } from "https://esm.sh/preact@10.19.6";
import { useState, useEffect } from "https://esm.sh/preact@10.19.6/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import { sb, hojeISO } from "../lib/supabase.js";

const html = htm.bind(h);

const DIAS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const dois = (n) => String(n).padStart(2, "0");
const isoDe = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
const somaDias = (iso, n) => { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return isoDe(d); };
const diaSemana = (iso) => new Date(iso + "T12:00:00").getDay();
const br = (iso) => `${iso.slice(8)}/${iso.slice(5, 7)}`;
const hora = (t) => (t ? t.slice(0, 5) : "");
const emMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const duracao = (min) => `${Math.floor(min / 60)}h${dois(Math.round(min % 60))}`;
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const apelido = (n) => { const p = n.split(" "); return p[0] === "Maria" && p.length > 1 ? (p[1] === "de" ? p[2] : `${p[0]} ${p[1]}`) : /Luzivan/.test(n) ? "Luzivan" : p[0]; };

// A escala que vale em um dia: se duas se cruzam, fica a mais nova.
export const escalaDoDia = (escala, dia) => {
  const validas = escala.filter((e) => e.inicio && e.inicio <= dia && (!e.fim || e.fim >= dia));
  const inicio = validas.reduce((m, e) => (e.inicio > m ? e.inicio : m), "");
  return validas.filter((e) => e.inicio === inicio && e.dia_semana === diaSemana(dia));
};

async function buscarTudo(montar) {
  const todos = [];
  for (let de = 0; ; de += 1000) {
    const r = await montar().range(de, de + 999);
    if (r.error) throw r.error;
    todos.push(...r.data);
    if (r.data.length < 1000) return todos;
  }
}

function Escala({ funcionarios, escala, recarregar }) {
  const hoje = hojeISO();
  // Quem sai no meio do período tem "fim" próprio; o período vai até o maior fim (ou fica aberto).
  const fimDe = (inicio) => { const f = escala.filter((e) => e.inicio === inicio).map((e) => e.fim); return f.includes(null) ? null : f.sort().pop(); };
  const periodos = [...new Set(escala.filter((e) => e.inicio).map((e) => e.inicio))].map((inicio) => ({ inicio, fim: fimDe(inicio) })).sort((a, b) => (a.inicio < b.inicio ? -1 : 1));
  const atual = periodos.filter((p) => p.inicio <= hoje && (!p.fim || p.fim >= hoje)).pop() || periodos[periodos.length - 1];
  const [escolhido, setEscolhido] = useState(atual ? atual.inicio : "");
  const [form, setForm] = useState(null);
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const periodo = periodos.find((p) => p.inicio === escolhido) || atual;
  if (!periodo) return html`<p class="vazio">Nenhuma escala cadastrada.</p>`;

  const linhas = escala.filter((e) => e.inicio === periodo.inicio);
  const naEscala = funcionarios.filter((f) => linhas.some((e) => e.funcionario_id === f.id))
    .sort((a, b) => { const e = (f) => Math.min(...linhas.filter((l) => l.funcionario_id === f.id && l.entrada).map((l) => emMin(l.entrada)), 9999); return e(a) - e(b) || a.nome.localeCompare(b.nome); });
  const saiu = (f) => { const fim = linhas.find((l) => l.funcionario_id === f.id).fim; return fim && fim !== periodo.fim ? fim : ""; };
  const semEscala = funcionarios.filter((f) => f.ativo && f.papel !== "gerencia" && !naEscala.includes(f));

  function abrir(f, d) {
    const e = linhas.find((l) => l.funcionario_id === f.id && l.dia_semana === d);
    setErro("");
    setForm({ id: e && e.id, f, d, entrada: hora(e && e.entrada), saida: hora(e && e.saida), de: hora(e && e.intervalo_de), ate: hora(e && e.intervalo_ate), obs: (e && e.turno) || "" });
  }
  async function gravar(ev, folga) {
    ev.preventDefault();
    if (!folga && (!form.entrada || !form.saida)) { setErro("Informe a entrada e a saída."); return; }
    setSalvando(true);
    const r = folga
      ? (form.id ? await sb.from("escala").delete().eq("id", form.id).select("id") : { data: [1] })
      : await sb.from("escala").upsert({ funcionario_id: form.f.id, dia_semana: form.d, inicio: periodo.inicio, fim: (linhas.find((l) => l.funcionario_id === form.f.id) || periodo).fim, entrada: form.entrada, saida: form.saida, intervalo_de: form.de || null, intervalo_ate: form.ate || null, turno: form.obs.trim() || null }, { onConflict: "funcionario_id,inicio,dia_semana" }).select("id");
    setSalvando(false);
    if (r.error || !r.data.length) { setErro("Não foi possível salvar. Tente de novo."); return; }
    setForm(null); recarregar();
  }
  const campo = (rotulo, chave, tipo) => html`<div><label>${rotulo}</label><input type=${tipo || "time"} value=${form[chave]} onInput=${(e) => setForm({ ...form, [chave]: e.target.value })} /></div>`;
  const rotuloPeriodo = (p) => (p.fim ? `De ${br(p.inicio)} a ${br(p.fim)}` : `A partir de ${br(p.inicio)}`) + (p === atual ? " (agora)" : "");

  return html`<div>
    <div class="sub-tabs" style="flex-wrap:wrap">${periodos.map((p) => html`<button key=${p.inicio} class=${"sub-tab" + (p === periodo ? " ativo" : "")} onClick=${() => { setEscolhido(p.inicio); setForm(null); }}>${rotuloPeriodo(p)}</button>`)}</div>
    ${form && html`<form class="card" onSubmit=${(ev) => gravar(ev, false)}>
      <h3>${apelido(form.f.nome)}, ${DIAS[form.d].toLowerCase()}</h3>
      <div class="linha-campos duas">${campo("Entrada", "entrada")}${campo("Saída", "saida")}${campo("Início do intervalo", "de")}${campo("Fim do intervalo", "ate")}</div>
      ${campo("Observação (opcional)", "obs", "text")}
      ${erro && html`<div class="msg-erro" style="margin-bottom:10px">${erro}</div>`}
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="botao" style="width:auto" type="submit" disabled=${salvando}>Salvar horário</button>
        <button class="botao-secundario" type="button" disabled=${salvando} onClick=${(ev) => gravar(ev, true)}>Marcar folga</button>
        <button class="botao-secundario-pequeno" type="button" onClick=${() => setForm(null)}>Cancelar</button>
      </div>
    </form>`}
    <div class="tabela-preview-wrap"><table class="tabela-escala">
      <thead><tr><th>Equipe</th>${[1, 2, 3, 4, 5, 6].map((d) => html`<th key=${d}>${DIAS[d]}</th>`)}</tr></thead>
      <tbody>${naEscala.map((f) => html`<tr key=${f.id}><th>${apelido(f.nome)}${saiu(f) && html`<small style="display:block;font-weight:400;color:var(--alerta)">Até ${br(saiu(f))}</small>`}</th>
        ${[1, 2, 3, 4, 5, 6].map((d) => {
          const e = linhas.find((l) => l.funcionario_id === f.id && l.dia_semana === d);
          const tipo = !e ? "folga" : !e.entrada ? "fechado" : emMin(e.entrada) < 720 ? "manha" : "noite";
          return html`<td key=${d}><button type="button" class=${"turno " + tipo} onClick=${() => abrir(f, d)}>
            ${!e ? "Folga" : !e.entrada ? e.turno : html`<b>${hora(e.entrada)} às ${hora(e.saida)}</b>${e.intervalo_de && html`<small>Intervalo ${hora(e.intervalo_de)}</small>`}${e.turno && html`<small>${e.turno}</small>`}`}
          </button></td>`;
        })}</tr>`)}</tbody>
    </table></div>
    <p class="vazio" style="font-size:0.78rem">Toque em um horário para mudar. Domingo é folga de todos.</p>
    ${semEscala.length > 0 && html`<div class="card"><h3>Fora desta escala</h3><p class="desc-form" style="margin:0 0 10px">Toque no nome para incluir, começando pela segunda-feira.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">${semEscala.map((f) => html`<button class="botao-pequeno" key=${f.id} onClick=${() => { abrir(f, 1); window.scrollTo(0, 0); }}>${f.nome}</button>`)}</div></div>`}
  </div>`;
}

// Junta as batidas por dia de trabalho: o que foi batido até as 5h pertence à noite anterior.
export function montarDias(batidas) {
  const dias = {};
  batidas.forEach((b) => {
    const t = new Date(b.momento), dia = isoDe(new Date(t.getTime() - 5 * 3600000)), k = b.funcionario_id + "|" + dia;
    const lista = (dias[k] = dias[k] || { funcionario_id: b.funcionario_id, dia, horas: [] }).horas;
    if (!lista.length || t - lista[lista.length - 1] > 120000) lista.push(t); // batida repetida em 2 minutos conta uma vez
  });
  return Object.values(dias);
}
const hm = (t) => `${dois(t.getHours())}:${dois(t.getMinutes())}`;

function avaliar(d, previsto, hoje) {
  const n = d.horas.length, avisos = [];
  let minutos = null;
  if (n === 4) minutos = (d.horas[1] - d.horas[0] + (d.horas[3] - d.horas[2])) / 60000;
  if (d.dia !== hoje && n !== 4) avisos.push(n < 4 ? `Faltou bater ${4 - n} ${4 - n === 1 ? "vez" : "vezes"}` : "Batida a mais, confira");
  if (!previsto) avisos.push("Não estava na escala");
  else if (n && previsto.entrada) {
    const dif = d.horas[0].getHours() * 60 + d.horas[0].getMinutes() - emMin(previsto.entrada);
    if (Math.abs(dif) > 120) avisos.push("Primeira batida fora do horário da escala");
    else if (dif > 10) avisos.push(`Entrou ${dif} min depois da escala`);
  }
  return { minutos, avisos };
}

function Ponto({ funcionarios, escala }) {
  const hoje = hojeISO();
  const [mes, setMes] = useState(hoje.slice(0, 7));
  const [batidas, setBatidas] = useState(null);
  const [ultima, setUltima] = useState(null);
  const [quem, setQuem] = useState("");
  const [texto, setTexto] = useState("");
  const [aviso, setAviso] = useState("");
  const [erro, setErro] = useState("");
  const [importando, setImportando] = useState(false);

  async function carregar() {
    setBatidas(null);
    const de = mes + "-01", ate = somaDias(somaDias(de, 31).slice(0, 7) + "-01", 0);
    try {
      const [lista, fim] = await Promise.all([
        buscarTudo(() => sb.from("ponto_batida").select("funcionario_id,momento").gte("momento", new Date(de + "T05:00:00").toISOString()).lt("momento", new Date(ate + "T05:00:00").toISOString()).order("momento").order("funcionario_id")),
        sb.from("ponto_batida").select("momento").order("momento", { ascending: false }).limit(1),
      ]);
      setBatidas(lista); setUltima(fim.data && fim.data[0] ? new Date(fim.data[0].momento) : null); setErro("");
    } catch (e) { setErro("Não foi possível carregar o ponto. Tente de novo."); setBatidas([]); }
  }
  useEffect(() => { carregar(); }, [mes]);

  async function lerArquivo(ev) {
    const f = ev.target.files[0];
    if (!f) return;
    const buf = await f.arrayBuffer();
    let t = new TextDecoder("utf-8").decode(buf);
    if (t.includes("\ufffd")) t = new TextDecoder("windows-1252").decode(buf);
    setTexto(t);
  }
  async function importar() {
    setAviso(""); setErro("");
    const comPonto = funcionarios.filter((f) => f.nome_ponto).map((f) => ({ id: f.id, n: semAcento(f.nome_ponto) }));
    const novas = new Map(), desconhecidos = new Set();
    texto.split(/\r?\n/).forEach((linha) => {
      const m = linha.match(/(\d{2})\/(\d{2})\/(\d{4})[ ,;"T]+(\d{2}):(\d{2})(?::(\d{2}))?/);
      if (!m) return;
      const alvo = semAcento(linha), f = comPonto.find((x) => alvo.includes(x.n));
      if (!f) { desconhecidos.add(linha.trim()); return; }
      const momento = new Date(`${m[3]}-${m[2]}-${m[1]}T${m[4]}:${m[5]}:${m[6] || "00"}`);
      if (!Number.isNaN(momento.getTime())) novas.set(f.id + momento.toISOString(), { funcionario_id: f.id, momento: momento.toISOString() });
    });
    if (!novas.size) { setErro("Não encontrei batidas nesse texto. Copie o relatório de Acessos do aparelho, com data, hora e nome."); return; }
    setImportando(true);
    const r = await sb.from("ponto_batida").upsert([...novas.values()], { onConflict: "funcionario_id,momento", ignoreDuplicates: true }).select("momento");
    setImportando(false);
    if (r.error) { setErro("Não foi possível importar. Tente de novo."); return; }
    setAviso(`Batidas novas: ${r.data.length}. Já estavam aqui: ${novas.size - r.data.length}.${desconhecidos.size ? ` Linhas sem pessoa da equipe, que ficaram de fora: ${desconhecidos.size}.` : ""}`);
    setTexto(""); carregar();
  }

  const equipe = funcionarios.filter((f) => f.nome_ponto && (f.ativo || (batidas || []).some((b) => b.funcionario_id === f.id)));
  const dias = montarDias(batidas || []).map((d) => ({ ...d, ...avaliar(d, escalaDoDia(escala, d.dia).find((e) => e.funcionario_id === d.funcionario_id && e.entrada), hoje) }));
  // Dias da escala em que a pessoa não bateu nenhuma vez (só até a última importação).
  const limite = ultima ? isoDe(new Date(ultima.getTime() - 5 * 3600000)) : "";
  const [ano, numMes] = mes.split("-").map(Number);
  for (let i = 1; i <= new Date(ano, numMes, 0).getDate(); i++) {
    const dia = `${mes}-${dois(i)}`;
    if (!batidas || !batidas.length || dia >= limite || dia >= hoje) break;
    escalaDoDia(escala, dia).filter((e) => e.entrada).forEach((e) => {
      if (equipe.some((f) => f.id === e.funcionario_id) && !dias.some((d) => d.dia === dia && d.funcionario_id === e.funcionario_id)) dias.push({ funcionario_id: e.funcionario_id, dia, horas: [], minutos: null, avisos: ["Sem nenhuma batida"] });
    });
  }
  const resumo = equipe.map((f) => {
    const meus = dias.filter((d) => d.funcionario_id === f.id);
    const cheios = meus.filter((d) => d.minutos !== null);
    return { f, trabalhados: meus.filter((d) => d.horas.length).length, cheios: cheios.length, minutos: cheios.reduce((s, d) => s + d.minutos, 0), avisos: meus.filter((d) => d.avisos.length).length };
  }).sort((a, b) => b.avisos - a.avisos);
  const detalhe = dias.filter((d) => (quem ? d.funcionario_id === quem : d.avisos.length)).sort((a, b) => (a.dia < b.dia ? 1 : a.dia > b.dia ? -1 : 0));
  const nome = (id) => apelido((funcionarios.find((f) => f.id === id) || { nome: "?" }).nome);
  const semAparelho = funcionarios.filter((f) => f.ativo && !f.nome_ponto && escala.some((e) => e.funcionario_id === f.id && e.inicio));

  return html`<div>
    <div class="linha-campos duas" style="max-width:520px">
      <div><label>Mês</label><input type="month" value=${mes} onChange=${(e) => e.target.value && setMes(e.target.value)} /></div>
      <div><label>Pessoa</label><select value=${quem} onChange=${(e) => setQuem(e.target.value)}><option value="">Todas</option>${equipe.map((f) => html`<option value=${f.id}>${apelido(f.nome)}</option>`)}</select></div>
    </div>
    ${ultima && html`<p class="desc-form" style="margin-top:0">Última batida importada: ${br(isoDe(ultima))} às ${hm(ultima)}. As horas somam só os dias com as 4 batidas.</p>`}
    ${erro && html`<div class="msg-erro" style="margin-bottom:12px">${erro}</div>`}
    ${!batidas && html`<p class="vazio">Carregando…</p>`}
    ${batidas && !batidas.length && html`<p class="vazio">Nenhuma batida em ${MESES[numMes - 1]}.</p>`}
    ${batidas && batidas.length > 0 && html`
      <div class="tabela-preview-wrap" style="margin-bottom:20px"><table class="tabela-preview"><thead><tr><th>Pessoa</th><th>Dias com ponto</th><th>Dias completos</th><th>Horas</th><th>Dias para conferir</th></tr></thead>
        <tbody>${resumo.map((r) => html`<tr key=${r.f.id}><td><button class="link-nome" onClick=${() => setQuem(r.f.id)}>${apelido(r.f.nome)}</button></td><td>${r.trabalhados}</td><td>${r.cheios}</td><td>${duracao(r.minutos)}</td><td>${r.avisos ? html`<span class="chip chip-alerta">${r.avisos}</span>` : "0"}</td></tr>`)}</tbody></table></div>
      ${semAparelho.length > 0 && html`<div class="alerta-banner">Na escala, mas sem cadastro no aparelho de ponto: ${semAparelho.map((f) => apelido(f.nome)).join(", ")}.</div>`}
      <h3>${quem ? `Dias de ${nome(quem)}` : "Dias para conferir"}</h3>
      ${!detalhe.length && html`<p class="vazio">Nada para mostrar.</p>`}
      <div class="lista-contas">${detalhe.map((d) => html`<div class="item-conta" key=${d.funcionario_id + d.dia}>
        <div class="item-conta-topo"><span class="item-conta-desc">${br(d.dia)}, ${DIAS[diaSemana(d.dia)].toLowerCase()}${quem ? "" : ` · ${nome(d.funcionario_id)}`}</span><span style="font-variant-numeric:tabular-nums">${d.minutos !== null ? duracao(d.minutos) : ""}</span></div>
        <div class="item-conta-meta" style="margin:0;font-variant-numeric:tabular-nums">${d.horas.map(hm).join("  ·  ") || "sem batidas"}</div>
        ${d.avisos.map((a) => html`<div style="color:var(--alerta);font-size:0.78rem;margin-top:4px">${a}</div>`)}
      </div>`)}</div>`}
    <div class="card" style="margin-top:22px">
      <h3>Trazer batidas à mão</h3>
      <p class="desc-form" style="margin-top:0">As batidas já chegam sozinhas do aparelho, todo dia às 11h30. Use aqui só se o envio falhar: no aparelho, abra Relatórios, Acessos. Mostre 300 por página, selecione tudo, copie e cole aqui. Também dá para enviar o arquivo exportado em CSV ou TXT. Batida repetida não entra duas vezes.</p>
      <textarea rows="4" value=${texto} onInput=${(e) => setTexto(e.target.value)} placeholder="Cole aqui o relatório"></textarea>
      <input type="file" accept=".csv,.txt" onChange=${lerArquivo} />
      <button class="botao" style="margin-top:10px" disabled=${!texto.trim() || importando} onClick=${importar}>${importando ? "Importando…" : "Importar batidas"}</button>
      ${aviso && html`<div style="color:var(--sucesso);font-size:0.84rem;margin-top:10px">${aviso}</div>`}
    </div>
  </div>`;
}

export default function Equipe() {
  const [aba, setAba] = useState("escala");
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  async function carregar() {
    const [f, e] = await Promise.all([sb.from("funcionario").select("id,nome,papel,ativo,nome_ponto").order("nome"), sb.from("escala").select("*")]);
    if (f.error || e.error) { setErro("Não foi possível carregar a equipe. Tente de novo."); return; }
    setDados({ funcionarios: f.data, escala: e.data }); setErro("");
  }
  useEffect(() => { carregar(); }, []);
  return html`<div>
    <h2>Escala e ponto</h2>
    <div class="sub-tabs">${[["escala", "Escala"], ["ponto", "Ponto"]].map(([v, r]) => html`<button key=${v} class=${"sub-tab" + (aba === v ? " ativo" : "")} onClick=${() => setAba(v)}>${r}</button>`)}</div>
    ${erro && html`<div class="msg-erro">${erro}</div>`}
    ${!dados && !erro && html`<p class="vazio">Carregando…</p>`}
    ${dados && aba === "escala" && html`<${Escala} ...${dados} recarregar=${carregar} />`}
    ${dados && aba === "ponto" && html`<${Ponto} ...${dados} />`}
  </div>`;
}
