import { h, render, Fragment } from "https://esm.sh/preact@10.19.6";
import { useState, useEffect } from "https://esm.sh/preact@10.19.6/hooks";
import htm from "https://esm.sh/htm@3.1.1";
import { sb, coletarAlertas, AMBIENTE } from "./lib/supabase.js";
import Cozinha from "./cozinha.js";

const html = htm.bind(h);

const VERSAO_CACHE = "47";
const PAPEIS_COM_ACESSO = ["gerencia", "cozinha", "caixa"];

// a ordem aqui é a ordem do menu; "grupo" é o título que separa as partes
const MODULOS = [
  { grupo: "Visão geral", rota: "clube", rotulo: "Clientes e atividades", pronto: true },
  { grupo: "Visão geral", rota: "dashboard", rotulo: "Dashboard", pronto: true },
  { grupo: "Visão geral", rota: "metas", rotulo: "Metas do mês", pronto: true },
  { grupo: "Atendimento", rota: "pedidos", rotulo: "Pedidos (WhatsApp)", pronto: true, caixa: true },
  { grupo: "Atendimento", rota: "config-pedidos", rotulo: "Configurar pedidos", pronto: true },
  { grupo: "Atendimento", rota: "reservas", rotulo: "Reservas", pronto: true, caixa: true },
  { grupo: "Atendimento", rota: "whatsapp", rotulo: "WhatsApp", pronto: true, caixa: true },
  { grupo: "Atendimento", rota: "triagem", rotulo: "Triagem da gestão", pronto: true },
  { grupo: "Atendimento", rota: "marketing", rotulo: "Marketing e CRM", pronto: true },
  { grupo: "Dinheiro", rota: "vendas", rotulo: "Vendas e Colibri", pronto: true },
  { grupo: "Dinheiro", rota: "financeiro", rotulo: "Financeiro", pronto: true },
  { grupo: "Dinheiro", rota: "compras", rotulo: "Compras e fornecedores", pronto: true },
  { grupo: "Cozinha e estoque", rota: "estoque", rotulo: "Estoque e CMV", pronto: true },
  { grupo: "Cozinha e estoque", rota: "etiquetas", rotulo: "Etiquetas", pronto: true },
  { grupo: "Equipe e empresa", rota: "equipe", rotulo: "Escala e ponto", pronto: true },
  { grupo: "Equipe e empresa", rota: "rh", rotulo: "RH e equipe", pronto: true },
  { grupo: "Equipe e empresa", rota: "documentos", rotulo: "Documentos e fiscal", pronto: true },
];

// O caixa vê só as telas marcadas com "caixa: true"; a gerência vê tudo.
const modulosDoPapel = (papel) => (papel === "caixa" ? MODULOS.filter((m) => m.caixa) : MODULOS);

function lerRota() {
  const hash = window.location.hash.replace(/^#\/?/, "");
  return hash || "clube";
}

function EmConstrucao({ rotulo }) {
  return html`<div class="em-construcao"><h2>${rotulo}</h2><p>Este módulo ainda não foi construído. Fale com o Claude para priorizá-lo.</p></div>`;
}

function Nav({ rotaAtual, nomeUsuario, onSair, contagemAlertas, modulos, editaSite }) {
  return html`
    <nav class="gestao-nav">
      <div class="gestao-nav-topo">
        <img class="logo-painel" src="../img/logo-serra.png" width="367" height="276" alt="Serra Dourada, gestão" />
        <a href="#/dashboard" class="nav-sino" title="Alertas pendentes" aria-label=${`Alertas pendentes: ${contagemAlertas}`}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9a6 6 0 0 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9" /><path d="M10 20a2.2 2.2 0 0 0 4 0" /></svg>
          ${contagemAlertas > 0 && html`<span class="nav-sino-contagem">${contagemAlertas > 9 ? "9+" : contagemAlertas}</span>`}
        </a>
      </div>
      <div class="gestao-nav-links">
        ${modulos.map((m, i) => html`
          ${(!i || modulos[i - 1].grupo !== m.grupo) && html`<div class="gestao-nav-grupo">${m.grupo}</div>`}
          <a href="#/${m.rota}" class=${"gestao-nav-link" + (rotaAtual === m.rota ? " ativo" : "") + (!m.pronto ? " desabilitado" : "")}>
            ${m.rotulo}
          </a>
        `)}
      </div>
      <div class="gestao-nav-site">
        ${editaSite && html`<a href="../admin/" target="_blank" rel="noopener">Editar o site</a>`}
        <a href="../">Ver o site</a>
      </div>
      <div class="gestao-nav-rodape">
        <div class="gestao-nav-usuario">${nomeUsuario}</div>
        <button class="botao-secundario-pequeno" onClick=${onSair}>Sair</button>
      </div>
    </nav>
  `;
}

// Só o e-mail fica guardado aqui. A senha quem guarda é o cofre do próprio navegador.
const CHAVE_EMAIL = "sd_gestao_email";
function emailSalvo() { try { return localStorage.getItem(CHAVE_EMAIL) || ""; } catch (e) { return ""; } }
async function salvarAcesso(email, senha, salvar) {
  try {
    if (!salvar) { localStorage.removeItem(CHAVE_EMAIL); return; }
    localStorage.setItem(CHAVE_EMAIL, email);
    if (window.PasswordCredential) await navigator.credentials.store(new PasswordCredential({ id: email, password: senha, name: "Gestão Serra Dourada" }));
  } catch (e) { /* navegador sem suporte: ele mesmo oferece salvar pelo formulário */ }
}

// Marca neste navegador que a pessoa tem acesso ao painel: a página inicial do site só mostra "Meu painel" com esta marca.
const CHAVE_PAINEL = "sd_painel";
function marcarPainel(temAcesso) {
  if (AMBIENTE === "teste") return;
  try { if (temAcesso) localStorage.setItem(CHAVE_PAINEL, "1"); else localStorage.removeItem(CHAVE_PAINEL); } catch (e) { /* sem armazenamento: o botão só não aparece */ }
}

function App() {
  const [sessao, setSessao] = useState(undefined);
  const [funcionario, setFuncionario] = useState(null);
  const [checandoAcesso, setChecandoAcesso] = useState(false);
  const [rota, setRota] = useState(lerRota());
  const [modulo, setModulo] = useState(null);
  const [verSenha, setVerSenha] = useState(false);
  const [erroLogin, setErroLogin] = useState("");
  const [entrando, setEntrando] = useState(false);
  const [contagemAlertas, setContagemAlertas] = useState(0);

  useEffect(() => {
    sb.auth.getSession().then((r) => setSessao(r.data.session || null));
    const { data: sub } = sb.auth.onAuthStateChange((_ev, s) => setSessao(s));
    const aoMudarHash = () => setRota(lerRota());
    window.addEventListener("hashchange", aoMudarHash);
    return () => { sub.subscription.unsubscribe(); window.removeEventListener("hashchange", aoMudarHash); };
  }, []);

  useEffect(() => {
    if (!sessao) { setFuncionario(null); return; }
    setChecandoAcesso(true);
    sb.from("funcionario").select("id,nome,papel,ativo").eq("user_id", sessao.user.id).maybeSingle()
      .then((r) => {
        setFuncionario(r.data || false);
        if (!r.error) marcarPainel(!!r.data && r.data.ativo && PAPEIS_COM_ACESSO.includes(r.data.papel));
      })
      .finally(() => setChecandoAcesso(false));
  }, [sessao && sessao.user.id]); // só quando troca a pessoa: voltar para a aba renova a sessão e não pode reiniciar a tela

  useEffect(() => {
    if (!funcionario || funcionario.papel !== "gerencia" || !funcionario.ativo) return;
    coletarAlertas().then((alertas) => setContagemAlertas(alertas.length));
  }, [funcionario]);

  useEffect(() => {
    const def = MODULOS.find((m) => m.rota === rota);
    if (!def || !def.pronto) { setModulo(() => null); return; }
    import(`./modules/${def.rota}.js?v=${VERSAO_CACHE}`).then((mod) => setModulo(() => mod.default));
  }, [rota]);

  async function entrar(ev) {
    ev.preventDefault();
    // lê direto dos campos: o preenchimento automático do navegador nem sempre avisa a página
    const campos = ev.currentTarget.elements;
    const email = campos.email.value.trim(), senha = campos.senha.value, salvar = campos.salvar.checked;
    setErroLogin("");
    setEntrando(true);
    try {
      const r = await sb.auth.signInWithPassword({ email, password: senha });
      if (r.error) setErroLogin("Não foi possível entrar: verifique e-mail e senha.");
      else salvarAcesso(email, senha, salvar);
    } catch (e) {
      setErroLogin("Erro de conexão. Tente novamente.");
    } finally {
      setEntrando(false);
    }
  }

  async function sair() {
    marcarPainel(false);
    await sb.auth.signOut({ scope: "local" }); // sai só deste aparelho, sem derrubar os outros
  }

  if (sessao === undefined) return html`<div class="tela-centro"><p>Carregando…</p></div>`;

  if (!sessao) {
    return html`
      <div class="tela-centro">
        <form class="card card-login" onSubmit=${entrar}>
          <img class="logo-painel" src="../img/logo-serra.png" width="367" height="276" alt="Serra Dourada" />
          <h2>Gestão</h2>
          <p class="desc">Acesso da equipe.</p>
          <label for="email">E-mail</label>
          <input type="email" id="email" name="email" defaultValue=${emailSalvo()} autocomplete="username" required />
          <label for="senha">Senha</label>
          <input type=${verSenha ? "text" : "password"} id="senha" name="senha" autocomplete="current-password" required />
          <label class="opcao-login"><input type="checkbox" checked=${verSenha} onChange=${(e) => setVerSenha(e.target.checked)} /> Mostrar senha</label>
          <label class="opcao-login"><input type="checkbox" name="salvar" defaultChecked /> Salvar meu acesso neste aparelho</label>
          <button class="botao" type="submit" disabled=${entrando}>${entrando ? "Entrando…" : "Entrar"}</button>
          ${erroLogin && html`<div class="msg-erro">${erroLogin}</div>`}
        </form>
      </div>
    `;
  }

  if (checandoAcesso || funcionario === null) {
    return html`<div class="tela-centro"><p>Verificando acesso…</p></div>`;
  }

  if (!funcionario || !funcionario.ativo || !PAPEIS_COM_ACESSO.includes(funcionario.papel)) {
    return html`
      <div class="tela-centro">
        <div class="card">
          <h2>Acesso restrito</h2>
          <p class="desc">Seu usuário ainda não tem acesso a este painel. Se você acredita que deveria ter acesso, fale com a administradora.</p>
          <button class="botao-secundario" onClick=${sair}>Sair</button>
        </div>
      </div>
    `;
  }

  if (funcionario.papel === "cozinha") {
    return h(Cozinha, { funcionario, onSair: sair });
  }

  const permitidos = modulosDoPapel(funcionario.papel);
  const def = permitidos.find((m) => m.rota === rota);
  if (!def) {
    // rota fora do papel (ex.: caixa abrindo o Financeiro): leva para a primeira tela permitida
    window.location.hash = "#/" + permitidos[0].rota;
    return html`<div class="tela-centro"><p>Carregando…</p></div>`;
  }

  return html`
    <div class="gestao-shell">
      <${Nav} rotaAtual=${rota} nomeUsuario=${funcionario.nome} onSair=${sair} contagemAlertas=${contagemAlertas} modulos=${permitidos} editaSite=${funcionario.papel === "gerencia"} />
      <main class="gestao-main">
        ${def.pronto && modulo ? h(modulo, {}) : html`<${EmConstrucao} rotulo=${def.rotulo} />`}
      </main>
    </div>
  `;
}

// Faixa fixa quando o painel está apontando para o ambiente de testes.
function FaixaAmbiente() {
  if (AMBIENTE !== "teste") return null;
  return html`<div style="position:sticky; top:0; z-index:50; background:#b3261e; color:#fff; text-align:center; font-weight:800; padding:8px; letter-spacing:0.04em;">
    AMBIENTE DE TESTES — nada aqui é pedido real · <a href="?ambiente=producao" style="color:#fff;">voltar ao sistema real</a>
  </div>`;
}

render(html`<${Fragment}><${FaixaAmbiente} /><${App} /></${Fragment}>`, document.getElementById("app"));
