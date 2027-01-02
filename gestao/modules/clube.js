// Clientes e atividades: resumo do site e do Clube Serra, lista de clientes cadastrados e o que aconteceu, em ordem.
import { h } from "https://esm.sh/preact@10.19.6";
import { useState, useEffect } from "https://esm.sh/preact@10.19.6/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import { sb, formatarDataHora, formatarMoeda, hojeISO } from "../lib/supabase.js";
import { calcularMes, calcularBar } from "./metas.js?v=46";
import { escalaDoDia } from "./equipe.js?v=46";

const html = htm.bind(h);

const ORIGENS = { whatsapp: "WhatsApp", site: "Site", instagram: "Instagram", delivery: "Delivery próprio", caixa: "Caixa", balcao: "Balcão do almoço", mesa: "Mesa" };
const INTERESSES = { almoco: "Almoço presencial", delivery: "Marmitex e delivery", happy_hour: "Happy hour", musica: "Música ao vivo", eventos: "Eventos e promoções" };
const CLIQUES = {
  cardapio: "Cardápio completo", cardapio_visual: "Cardápio com fotos", almoco: "Almoço", happy_hour: "Happy hour", promocao_dia: "Promoção de hoje",
  promocao_semana: "Promoções da semana", avaliacao: "Avaliar atendimento", reserva_whatsapp: "Fazer reserva", whatsapp_direto: "Falar no WhatsApp", maps: "Como chegar",
  horario: "Horário", eventos: "Eventos", avaliar_google: "Avaliar no Google", instagram: "Instagram", trabalhe_conosco: "Trabalhe conosco",
};
const DIAS_RESUMO = 30, DIAS_GRAFICO = 14;
const dois = (n) => String(n).padStart(2, "0");
const diaLocal = (iso) => { const d = new Date(iso); return `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`; };
const nomeClique = (t) => CLIQUES[t] || (String(t || "").startsWith("promo_") ? "Jogo da promoção" : t || "Outro botão");
const ehClube = (a) => a.tipo === "pageview" && String(a.botao_tipo || "").startsWith("clube:");
const niver = (m) => (m.aniversario_dia ? `${dois(m.aniversario_dia)}/${dois(m.aniversario_mes)}` : "");
const fone = (t) => String(t || "").replace(/^(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");
const semAcento = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
// Dias até o próximo aniversário (0 = hoje), virando o ano quando preciso.
function diasParaNiver(m) {
  if (!m.aniversario_dia) return null;
  const hoje = new Date(); hoje.setHours(0, 0, 0, 0);
  let d = new Date(hoje.getFullYear(), m.aniversario_mes - 1, m.aniversario_dia);
  if (d < hoje) d = new Date(hoje.getFullYear() + 1, m.aniversario_mes - 1, m.aniversario_dia);
  return Math.round((d - hoje) / 86400000);
}
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;

// O banco devolve no máximo 1000 linhas por vez.
async function buscarTudo(montar) {
  const todos = [];
  for (let de = 0; ; de += 1000) {
    const r = await montar().range(de, de + 999);
    if (r.error) throw r.error;
    todos.push(...r.data);
    if (r.data.length < 1000) return todos;
  }
}

// Meta e escala de hoje. Se falhar, o resto da tela continua funcionando.
async function buscarCasa() {
  const mes = hojeISO().slice(0, 7);
  const [vendas, meta, escala, equipe] = await Promise.all([
    sb.from("faturamento_dia").select("dia,almoco,noite").gte("dia", mes + "-01"),
    sb.from("meta_faturamento").select("valor_meta,meta_bar,faixas_bar").eq("mes", mes + "-01").maybeSingle(),
    sb.from("escala").select("*"), sb.from("funcionario").select("id,nome"),
  ]);
  if (vendas.error || meta.error || escala.error || equipe.error) return null;
  const nomes = Object.fromEntries(equipe.data.map((f) => [f.id, f.nome.split(" ")[0] === "Maria" ? f.nome.replace("Maria de ", "").split(" ").slice(0, f.nome.startsWith("Maria de") ? 1 : 2).join(" ") : f.nome.includes("Luzivan") ? "Luzivan" : f.nome.split(" ")[0]]));
  const turnos = escalaDoDia(escala.data, hojeISO()).filter((e) => e.entrada).sort((a, b) => (a.entrada < b.entrada ? -1 : 1));
  const valor = meta.data ? Number(meta.data.valor_meta) : 0;
  return { valor, bar: calcularBar(mes, vendas.data, meta.data), mes: calcularMes(mes, vendas.data, valor), turnos: turnos.map((e) => ({ nome: nomes[e.funcionario_id] || "?", hora: `${e.entrada.slice(0, 5)} às ${e.saida.slice(0, 5)}` })) };
}

async function buscarDados() {
  const inicio = new Date(); inicio.setHours(0, 0, 0, 0); inicio.setDate(inicio.getDate() - (DIAS_RESUMO - 1));
  const desde = inicio.toISOString();
  const [membros, acessos, avaliacoes, reservas] = await Promise.all([
    buscarTudo(() => sb.from("cliente").select("*").not("numero_membro", "is", null).order("numero_membro", { ascending: false })),
    buscarTudo(() => sb.from("pagina_acesso_log").select("id,tipo,botao_tipo,criado_em").gte("criado_em", desde).order("id", { ascending: false })),
    buscarTudo(() => sb.from("avaliacao_atendimento").select("id,nota,sugestao,nome_cliente,created_at").gte("created_at", desde).order("created_at", { ascending: false })),
    buscarTudo(() => sb.from("reserva").select("id,cliente_nome,data,horario,pessoas,criado_em").gte("criado_em", desde).order("criado_em", { ascending: false })),
  ]);
  return { membros, acessos, avaliacoes, reservas, casa: await buscarCasa() };
}

function Barras({ linhas }) {
  const topo = Math.max(1, ...linhas.map((l) => l[1]));
  return linhas.map(([rotulo, n]) => html`<div class="barra-linha" key=${rotulo}>
    <span class="rotulo" style="width:150px;text-transform:none">${rotulo}</span>
    <div class="barra"><div class="barra-preenchida" style=${`width:${(n / topo) * 100}%`}></div></div>
    <span class="valor" style="width:44px">${n}</span>
  </div>`);
}

function PorDia({ titulo, dias, contagem }) {
  const topo = Math.max(1, ...dias.map((d) => contagem[d] || 0));
  return html`<div class="card">
    <h3>${titulo}</h3>
    <div style="display:flex;align-items:flex-end;gap:4px;">
      ${dias.map((d) => {
        const n = contagem[d] || 0;
        return html`<div key=${d} title=${`${d.slice(8)}/${d.slice(5, 7)}: ${n}`} style="flex:1;min-width:0;text-align:center;font-size:0.66rem;color:var(--texto-suave);font-variant-numeric:tabular-nums">
          <div style="color:var(--texto);margin-bottom:3px">${n || ""}</div>
          <div style=${`height:${n ? Math.max(3, Math.round((n / topo) * 90)) : 1}px;background:${n ? "var(--dourado)" : "var(--borda)"};border-radius:4px 4px 0 0`}></div>
          <div style="margin-top:4px">${d.slice(8)}</div>
        </div>`;
      })}
    </div>
  </div>`;
}

function Resumo({ dados, abrir }) {
  const { membros, acessos, casa } = dados;
  const hoje = hojeISO();
  const dias = Array.from({ length: DIAS_GRAFICO }, (_, i) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (DIAS_GRAFICO - 1 - i)); return diaLocal(d); });
  const visitasDia = {}, cadastrosDia = {}, cliques = {}, visitasOrigem = {};
  let visitasClube = 0;
  acessos.forEach((a) => {
    if (ehClube(a)) { visitasClube++; const o = a.botao_tipo.slice(6); visitasOrigem[o] = (visitasOrigem[o] || 0) + 1; }
    else if (a.tipo === "pageview") { const d = diaLocal(a.criado_em); visitasDia[d] = (visitasDia[d] || 0) + 1; }
    else { const n = nomeClique(a.botao_tipo); cliques[n] = (cliques[n] || 0) + 1; }
  });
  membros.forEach((m) => { const d = diaLocal(m.entrou_clube_em); cadastrosDia[d] = (cadastrosDia[d] || 0) + 1; });
  const aniversariantes = membros.map((m) => ({ m, em: diasParaNiver(m) })).filter((x) => x.em !== null && x.em <= 30).sort((a, b) => a.em - b.em);
  const origens = Object.entries(ORIGENS).map(([o, r]) => [r, membros.filter((m) => m.origem === o).length, visitasOrigem[o] || 0]).filter((l) => l[1] || l[2]).sort((a, b) => b[1] - a[1]);

  return html`<div>
    ${casa && html`<div class="colunas-financeiro" style="row-gap:0;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr))">
      <div class="card"><h3>${casa.bar ? "Meta do bar (noite)" : "Meta do mês"}</h3>
        ${casa.bar && html`<div class="toggle-linha"><span>Vendido à noite</span><b>${formatarMoeda(casa.bar.noite)}</b></div>
          <div class="toggle-linha"><span>Meta</span><b>${formatarMoeda(casa.bar.meta)}</b></div>
          <div class="toggle-linha"><span>${casa.bar.falta > 0 ? "Falta" : "Passou da meta em"}</span><b style="color:var(--dourado-claro)">${formatarMoeda(Math.abs(casa.bar.meta - casa.bar.noite))}</b></div>`}
        <div class="toggle-linha"><span>${casa.bar ? "Vendido na casa toda" : "Vendido"}</span><b>${formatarMoeda(casa.mes.total)}</b></div>
        ${(!casa.bar || casa.valor > 0) && html`<div class="toggle-linha"><span>${casa.bar ? "Meta da casa toda" : "Meta"}</span><b>${casa.valor ? formatarMoeda(casa.valor) : "não definida"}</b></div>`}
        ${casa.valor > 0 && html`<div class="toggle-linha"><span>${casa.mes.falta > 0 ? "Falta" : "Passou da meta em"}</span><b style="color:var(--dourado-claro)">${formatarMoeda(Math.abs(casa.valor - casa.mes.total))}</b></div>`}
        <a class="botao-pequeno" style="display:inline-block;text-decoration:none;margin-top:8px" href="#/metas">${casa.valor || casa.bar ? "Ver detalhes" : "Definir a meta"}</a></div>
      <div class="card"><h3>Escala de hoje</h3>
        ${!casa.turnos.length && html`<p class="vazio">Ninguém escalado hoje.</p>`}
        ${casa.turnos.map((t) => html`<div class="toggle-linha" style="font-size:0.84rem;padding:2px 0" key=${t.nome}><span>${t.nome}</span><span style="color:var(--texto-suave)">${t.hora}</span></div>`)}
        <a class="botao-pequeno" style="display:inline-block;text-decoration:none;margin-top:8px" href="#/equipe">Ver escala e ponto</a></div>
    </div>`}
    <div class="stat-grid duas">
      <div class="stat-box"><div class="stat-num">${membros.length}</div><div class="stat-lbl">Clientes cadastrados</div></div>
      <div class="stat-box"><div class="stat-num">${cadastrosDia[hoje] || 0}</div><div class="stat-lbl">Cadastros hoje</div></div>
      <div class="stat-box"><div class="stat-num">${membros.filter((m) => m.consentimento_marketing).length}</div><div class="stat-lbl">Aceitam receber mensagens</div></div>
      <div class="stat-box"><div class="stat-num">${visitasDia[hoje] || 0}</div><div class="stat-lbl">Visitas ao site hoje</div></div>
    </div>
    <div class="colunas-financeiro" style="row-gap:0;grid-template-columns:repeat(auto-fit,minmax(min(100%,330px),1fr))">
      <${PorDia} titulo=${`Cadastros por dia (${DIAS_GRAFICO} dias)`} dias=${dias} contagem=${cadastrosDia} />
      <${PorDia} titulo=${`Visitas ao site por dia (${DIAS_GRAFICO} dias)`} dias=${dias} contagem=${visitasDia} />
      <div class="card">
        <h3>Do que os clientes gostam</h3>
        <${Barras} linhas=${Object.entries(INTERESSES).map(([i, r]) => [r, membros.filter((m) => (m.interesses || []).includes(i)).length]).sort((a, b) => b[1] - a[1])} />
      </div>
      <div class="card">
        <h3>Botões mais clicados no site (${DIAS_RESUMO} dias)</h3>
        ${Object.keys(cliques).length ? html`<${Barras} linhas=${Object.entries(cliques).sort((a, b) => b[1] - a[1]).slice(0, 8)} />` : html`<p class="vazio">Nenhum clique no período.</p>`}
      </div>
      <div class="card">
        <h3>De onde vieram os cadastros</h3>
        ${!origens.length && html`<p class="vazio">Nenhum cadastro ainda.</p>`}
        ${origens.map(([r, c, v]) => html`<div class="toggle-linha" style="font-size:0.84rem" key=${r}><span>${r}</span><span style="color:var(--texto-suave)">${plural(c, "cadastro", "cadastros")} · ${plural(v, "visita", "visitas")}</span></div>`)}
        <p class="vazio" style="font-size:0.76rem;margin:10px 0 0">A página de cadastro foi aberta ${plural(visitasClube, "vez", "vezes")} em ${DIAS_RESUMO} dias.</p>
      </div>
      <div class="card">
        <h3>Próximos aniversários (30 dias)</h3>
        ${!aniversariantes.length && html`<p class="vazio">Nenhum nos próximos 30 dias.</p>`}
        ${aniversariantes.map(({ m, em }) => html`<div class="toggle-linha" style="font-size:0.84rem" key=${m.id}><span>${niver(m)} · ${m.nome}${em === 0 ? " (hoje!)" : ""}</span>${!m.consentimento_marketing && html`<span class="chip chip-neutro">Não enviar</span>`}</div>`)}
      </div>
    </div>
    <button class="botao-secundario" onClick=${() => abrir("clientes")}>Ver todos os clientes</button>
  </div>`;
}

function baixarPlanilha(lista) {
  // Aspas e apóstrofo evitam que um nome digitado na página vire fórmula no Excel.
  const celula = (v) => { const t = String(v ?? "").replace(/"/g, '""'); return `"${/^[=+\-@\t\r]/.test(t) ? "'" + t : t}"`; };
  const linhas = [["Nome", "WhatsApp", "Aniversário", "Gosta de", "Aceita mensagens", "Origem", "Cadastro em", "Código"]].concat(lista.map((m) => [
    m.nome, fone(m.telefone), niver(m), (m.interesses || []).map((i) => INTERESSES[i] || i).join(", "), m.consentimento_marketing ? "Sim" : "Não", ORIGENS[m.origem] || "", formatarDataHora(m.entrou_clube_em), m.codigo_membro]));
  const url = URL.createObjectURL(new Blob(["\ufeff" + linhas.map((l) => l.map(celula).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url; a.download = `clientes-clube-serra-${hojeISO()}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Clientes({ membros, recarregar }) {
  const [busca, setBusca] = useState("");
  const [interesse, setInteresse] = useState("");
  const [mensagens, setMensagens] = useState("");
  const [mes, setMes] = useState("");
  const [erro, setErro] = useState("");

  async function descadastrar(m) {
    if (!confirm(`Parar de enviar mensagens para ${m.nome}? A pessoa continua no clube.`)) return;
    const r = await sb.from("cliente").update({ consentimento_marketing: false, consentimento_retirado_em: new Date().toISOString() }).eq("id", m.id).select("id");
    if (r.error || !r.data.length) { setErro("Não foi possível registrar a saída. Tente de novo."); return; }
    setErro(""); recarregar();
  }

  const termo = semAcento(busca.trim()), numeros = busca.replace(/\D/g, "");
  const lista = membros.filter((m) =>
    (!termo || semAcento(m.nome).includes(termo) || semAcento(m.codigo_membro).includes(termo) || (numeros.length > 3 && (m.telefone || "").replace(/\D/g, "").includes(numeros))) &&
    (!interesse || (m.interesses || []).includes(interesse)) && (!mes || m.aniversario_mes === Number(mes)) &&
    (!mensagens || (mensagens === "sim") === !!m.consentimento_marketing));
  const zap = (t) => { const n = String(t || "").replace(/\D/g, ""); return "https://wa.me/" + (n.length <= 11 ? "55" + n : n); };

  return html`<div>
    ${erro && html`<div class="msg-erro">${erro}</div>`}
    <div class="linha-campos duas">
      <div><label>Nome, telefone ou código</label><input type="text" value=${busca} onInput=${(e) => setBusca(e.target.value)} /></div>
      <div><label>Gosta de</label><select value=${interesse} onChange=${(e) => setInteresse(e.target.value)}>
        <option value="">Tudo</option>${Object.entries(INTERESSES).map(([v, r]) => html`<option value=${v}>${r}</option>`)}</select></div>
      <div><label>Mensagens</label><select value=${mensagens} onChange=${(e) => setMensagens(e.target.value)}>
        <option value="">Todos</option><option value="sim">Aceita receber</option><option value="nao">Não enviar</option></select></div>
      <div><label>Aniversário no mês</label><select value=${mes} onChange=${(e) => setMes(e.target.value)}>
        <option value="">Qualquer mês</option>${["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"].map((n, i) => html`<option value=${i + 1}>${n}</option>`)}</select></div>
    </div>
    <div class="toggle-linha" style="margin-bottom:12px">
      <h3 style="margin:0">${plural(lista.length, "cliente", "clientes")}</h3>
      <button type="button" class="botao-pequeno" disabled=${!lista.length} onClick=${() => baixarPlanilha(lista)}>Baixar planilha</button>
    </div>
    ${!lista.length && html`<p class="vazio">Nenhum cliente encontrado.</p>`}
    <div class="lista-contas">
      ${lista.slice(0, 200).map((m) => html`<div class="item-conta" key=${m.id}>
        <div class="item-conta-topo">
          <span class="item-conta-desc">${m.nome}</span>
          ${m.consentimento_marketing ? html`<span class="chip chip-ok">Aceita mensagens</span>` : html`<span class="chip chip-neutro">Não enviar</span>`}
        </div>
        <div class="item-conta-meta" style="line-height:1.6">
          ${fone(m.telefone)}${niver(m) ? ` · aniversário ${niver(m)}` : ""} · veio por ${ORIGENS[m.origem] || "não informado"}<br />
          Gosta de: ${(m.interesses || []).map((i) => INTERESSES[i] || i).join(", ") || "não informou"}<br />
          Cadastro em ${formatarDataHora(m.entrou_clube_em)} · ${m.codigo_membro}
        </div>
        ${m.consentimento_marketing && html`<div style="display:flex;gap:8px;flex-wrap:wrap">
          <a class="botao-pequeno" style="text-decoration:none" href=${zap(m.telefone)} target="_blank" rel="noopener">Abrir no WhatsApp</a>
          <button type="button" class="botao-secundario-pequeno" onClick=${() => descadastrar(m)}>Pediu para sair das mensagens</button>
        </div>`}
      </div>`)}
    </div>
    ${lista.length > 200 && html`<p class="vazio">Mostrando os 200 mais recentes. Use a busca para achar os outros.</p>`}
  </div>`;
}

const TIPOS = { cadastro: "Cadastro", clique: "Clique", visita: "Visita", avaliacao: "Avaliação", reserva: "Reserva" };

function Atividades({ dados }) {
  const [tipo, setTipo] = useState("");
  const [limite, setLimite] = useState(50);
  const inicio = Date.now() - DIAS_RESUMO * 86400000;
  const itens = [
    ...dados.membros.filter((m) => new Date(m.entrou_clube_em) > inicio).map((m) => ({ id: "m" + m.id, tipo: "cadastro", em: m.entrou_clube_em, texto: `${m.nome} entrou no Clube Serra` })),
    ...dados.acessos.map((a) => a.tipo === "click"
      ? { id: "a" + a.id, tipo: "clique", em: a.criado_em, texto: `Clicaram em “${nomeClique(a.botao_tipo)}”` }
      : { id: "a" + a.id, tipo: "visita", em: a.criado_em, texto: ehClube(a) ? `Abriram a página de cadastro (${ORIGENS[a.botao_tipo.slice(6)] || "Site"})` : "Abriram o site" }),
    ...dados.avaliacoes.map((v) => ({ id: "v" + v.id, tipo: "avaliacao", ruim: v.nota <= 3, em: v.created_at, texto: `${v.nome_cliente || "Um cliente"} avaliou com nota ${v.nota}${v.sugestao ? `: ${v.sugestao}` : ""}` })),
    ...dados.reservas.map((r) => ({ id: "r" + r.id, tipo: "reserva", em: r.criado_em, texto: `Reserva de ${r.cliente_nome || "cliente"}, ${plural(r.pessoas, "pessoa", "pessoas")}, ${r.data.slice(8)}/${r.data.slice(5, 7)} às ${String(r.horario).slice(0, 5)}` })),
  ].filter((i) => !tipo || i.tipo === tipo).sort((a, b) => new Date(b.em) - new Date(a.em));

  return html`<div>
    <div class="sub-tabs" style="flex-wrap:wrap">
      ${[["", "Tudo"], ...Object.entries(TIPOS)].map(([v, r]) => html`<button key=${v} class=${"sub-tab" + (tipo === v ? " ativo" : "")} onClick=${() => { setTipo(v); setLimite(50); }}>${r}</button>`)}
    </div>
    <p class="desc-form" style="margin-top:0">Últimos ${DIAS_RESUMO} dias. Visitas e cliques são anônimos: só o cadastro diz quem é a pessoa.</p>
    ${!itens.length && html`<p class="vazio">Nada registrado no período.</p>`}
    <div class="lista-contas">
      ${itens.slice(0, limite).map((i) => html`<div class="item-conta" key=${i.id}>
        <div class="item-conta-topo" style="margin:0">
          <span style="font-size:0.86rem;overflow-wrap:anywhere;min-width:0">${i.texto}</span>
          <span class=${"chip " + (i.ruim ? "chip-erro" : i.tipo === "cadastro" ? "chip-ok" : i.tipo === "visita" || i.tipo === "clique" ? "chip-neutro" : "chip-alerta")}>${TIPOS[i.tipo]}</span>
        </div>
        <div class="item-conta-meta" style="margin:3px 0 0">${formatarDataHora(i.em)}</div>
      </div>`)}
    </div>
    ${itens.length > limite && html`<button class="botao-secundario" style="margin-top:12px" onClick=${() => setLimite(limite + 50)}>Mostrar mais</button>`}
  </div>`;
}

export default function ClientesAtividades() {
  const [aba, setAba] = useState("resumo");
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [atualizado, setAtualizado] = useState("");

  async function carregar() {
    try {
      setDados(await buscarDados()); setErro("");
      setAtualizado(new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }));
    } catch (e) { setErro("Não foi possível atualizar. Confira a internet e toque em Atualizar."); }
  }
  useEffect(() => {
    carregar();
    const t = setInterval(() => { if (!document.hidden) carregar(); }, 60000);
    return () => clearInterval(t);
  }, []);

  return html`<div>
    <div class="toggle-linha"><h2>Clientes e atividades</h2>
      <button class="botao-secundario-pequeno" onClick=${carregar}>Atualizar${atualizado && ` (${atualizado})`}</button></div>
    <div class="sub-tabs">
      ${[["resumo", "Resumo"], ["clientes", "Clientes"], ["atividades", "Atividades"]].map(([v, r]) => html`<button key=${v} class=${"sub-tab" + (aba === v ? " ativo" : "")} onClick=${() => setAba(v)}>${r}</button>`)}
    </div>
    ${erro && html`<div class="msg-erro" style="margin-bottom:12px">${erro}</div>`}
    ${!dados && !erro && html`<p class="vazio">Carregando…</p>`}
    ${dados && aba === "resumo" && html`<${Resumo} dados=${dados} abrir=${setAba} />`}
    ${dados && aba === "clientes" && html`<${Clientes} membros=${dados.membros} recarregar=${carregar} />`}
    ${dados && aba === "atividades" && html`<${Atividades} dados=${dados} />`}
  </div>`;
}
