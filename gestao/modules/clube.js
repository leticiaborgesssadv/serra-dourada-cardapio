// Painel do Clube Serra: cadastros, conversão por origem, interesses, aniversários e descadastro.
import { h } from "https://esm.sh/preact@10.19.6";
import { useState, useEffect } from "https://esm.sh/preact@10.19.6/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import { sb } from "../lib/supabase.js";

const html = htm.bind(h);

const ORIGENS = { mesa: "Mesa", balcao: "Balcão do almoço", caixa: "Caixa", instagram: "Instagram", whatsapp: "WhatsApp", delivery: "Delivery próprio", site: "Site / sem origem" };
const INTERESSES = { almoco: "Almoço presencial", delivery: "Marmitex e delivery", happy_hour: "Happy hour", musica: "Música ao vivo", eventos: "Eventos e promoções" };
const doisDigitos = (n) => String(n).padStart(2, "0");

async function buscarMembros() {
  const todos = [];
  for (let de = 0; ; de += 1000) {
    const r = await sb.from("cliente").select("*").not("numero_membro", "is", null).order("numero_membro", { ascending: false }).range(de, de + 999);
    if (r.error) throw r.error;
    todos.push(...r.data);
    if (r.data.length < 1000) return todos;
  }
}

async function buscarVisitas() {
  const pares = await Promise.all(Object.keys(ORIGENS).map(async (o) => {
    const r = await sb.from("pagina_acesso_log").select("id", { count: "exact", head: true }).eq("tipo", "pageview").eq("botao_tipo", "clube:" + o);
    if (r.error) throw r.error;
    return [o, r.count || 0];
  }));
  return Object.fromEntries(pares);
}

export function PainelClube() {
  const [dados, setDados] = useState(null);
  const [erro, setErro] = useState("");
  const [busca, setBusca] = useState("");
  const [interesse, setInteresse] = useState("");
  const [soAceite, setSoAceite] = useState(false);

  async function carregar() {
    try {
      const [membros, visitas] = await Promise.all([buscarMembros(), buscarVisitas()]);
      setDados({ membros, visitas }); setErro("");
    } catch (e) { setErro("Não foi possível carregar o Clube Serra. Tente de novo."); }
  }
  useEffect(() => { carregar(); }, []);

  async function descadastrar(m) {
    if (!confirm(`Parar de enviar mensagens para ${m.nome}? A pessoa continua no clube.`)) return;
    const r = await sb.from("cliente").update({ consentimento_marketing: false, consentimento_retirado_em: new Date().toISOString() }).eq("id", m.id);
    if (r.error) { setErro("Não foi possível registrar a saída. Tente de novo."); return; }
    carregar();
  }

  if (erro && !dados) return html`<div class="msg-erro">${erro}</div>`;
  if (!dados) return html`<p class="vazio">Carregando…</p>`;

  const { membros, visitas } = dados;
  const totalVisitas = Object.values(visitas).reduce((a, b) => a + b, 0);
  const aceitam = membros.filter((m) => m.consentimento_marketing).length;
  const taxa = (c, v) => (v ? Math.round((c / v) * 100) + "%" : "—");
  const mes = new Date().getMonth() + 1;
  const aniversariantes = membros.filter((m) => m.aniversario_mes === mes && m.consentimento_marketing).sort((a, b) => a.aniversario_dia - b.aniversario_dia);
  const termo = busca.trim().toLowerCase(), numeros = busca.replace(/\D/g, "");
  const lista = membros.filter((m) =>
    (!termo || m.nome.toLowerCase().includes(termo) || (m.codigo_membro || "").toLowerCase().includes(termo) || (numeros.length > 3 && (m.telefone || "").includes(numeros))) &&
    (!interesse || (m.interesses || []).includes(interesse)) && (!soAceite || m.consentimento_marketing));

  return html`
    <div>
      ${erro && html`<div class="msg-erro">${erro}</div>`}
      <div class="stat-grid">
        <div class="stat-box"><div class="stat-num">${membros.length}</div><div class="stat-lbl">Membros</div></div>
        <div class="stat-box"><div class="stat-num">${aceitam}</div><div class="stat-lbl">Aceitam mensagens</div></div>
        <div class="stat-box"><div class="stat-num">${taxa(membros.length, totalVisitas)}</div><div class="stat-lbl">Visitas que viraram cadastro</div></div>
      </div>

      <h3 class="titulo-lista">De onde vieram</h3>
      <div class="lista-contas">
        ${Object.entries(ORIGENS).map(([o, rotulo]) => {
          const c = membros.filter((m) => m.origem === o).length;
          return html`<div class="item-conta" key=${o}>
            <div class="item-conta-topo"><span class="item-conta-desc">${rotulo}</span><span>${taxa(c, visitas[o])}</span></div>
            <div class="item-conta-meta">${visitas[o]} visitas · ${c} cadastros</div>
          </div>`;
        })}
      </div>

      <h3 class="titulo-lista">Do que mais gostam</h3>
      <div class="lista-contas">
        ${Object.entries(INTERESSES).map(([i, rotulo]) => html`<div class="item-conta" key=${i}>
          <div class="item-conta-topo"><span class="item-conta-desc">${rotulo}</span><span>${membros.filter((m) => (m.interesses || []).includes(i)).length}</span></div>
        </div>`)}
      </div>

      <h3 class="titulo-lista">Aniversariantes do mês que aceitam mensagens</h3>
      ${!aniversariantes.length && html`<p class="vazio">Nenhum neste mês.</p>`}
      <div class="lista-contas">
        ${aniversariantes.map((m) => html`<div class="item-conta" key=${m.id}>
          <div class="item-conta-topo"><span class="item-conta-desc">${m.nome}</span><span>${doisDigitos(m.aniversario_dia)}/${doisDigitos(m.aniversario_mes)}</span></div>
          <div class="item-conta-meta">${m.telefone}</div>
        </div>`)}
      </div>

      <h3 class="titulo-lista">Membros (${lista.length})</h3>
      <div class="linha-campos">
        <div><label>Buscar por nome, código ou telefone</label><input type="text" value=${busca} onInput=${(e) => setBusca(e.target.value)} /></div>
        <div><label>Interesse</label><select value=${interesse} onChange=${(e) => setInteresse(e.target.value)}>
          <option value="">Todos</option>${Object.entries(INTERESSES).map(([v, r]) => html`<option value=${v}>${r}</option>`)}
        </select></div>
      </div>
      <div class="toggle-linha" style="margin-bottom:12px;">
        <label style="margin:0">Mostrar só quem aceita mensagens</label>
        <input type="checkbox" checked=${soAceite} onChange=${(e) => setSoAceite(e.target.checked)} />
      </div>
      ${!lista.length && html`<p class="vazio">Nenhum membro encontrado.</p>`}
      <div class="lista-contas">
        ${lista.slice(0, 200).map((m) => html`<div class="item-conta" key=${m.id}>
          <div class="item-conta-topo">
            <span class="item-conta-desc">${m.nome}</span>
            ${m.consentimento_marketing ? html`<span class="chip chip-ok">Aceita mensagens</span>` : html`<span class="chip chip-neutro">Não enviar</span>`}
          </div>
          <div class="item-conta-meta">${m.codigo_membro} · ${m.telefone} · ${ORIGENS[m.origem] || "—"}</div>
          ${m.consentimento_marketing && html`<button type="button" class="botao-pequeno" style="margin-top:6px" onClick=${() => descadastrar(m)}>Pediu para sair das mensagens</button>`}
        </div>`)}
      </div>
      ${lista.length > 200 && html`<p class="vazio">Mostrando os 200 mais recentes. Use a busca para achar os outros.</p>`}
    </div>
  `;
}
