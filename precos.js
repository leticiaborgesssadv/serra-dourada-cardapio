// Preços vindos do painel. Se a consulta falhar, ficam os valores escritos na página.
(function () {
  var chave = "sb_publishable_Zsg8lPJjUHK5-okGOuYc9g_VbKilzQG";
  fetch("https://bhxnhiggogosootbtwpb.supabase.co/rest/v1/cardapio_publico?select=nome,preco&ativo=eq.true", { headers: { apikey: chave, Authorization: "Bearer " + chave } })
    .then(function (r) { return r.ok ? r.json() : []; })
    .then(function (itens) {
      var mapa = {};
      itens.forEach(function (i) { mapa[i.nome] = Number(i.preco); });
      document.querySelectorAll("[data-item]").forEach(function (el) {
        var p = mapa[el.getAttribute("data-item")];
        if (p > 0) el.textContent = "R$ " + p.toFixed(2).replace(".", ",");
      });
      document.documentElement.setAttribute("data-precos", itens.length ? "painel" : "fixos");
    }).catch(function () {});
})();
