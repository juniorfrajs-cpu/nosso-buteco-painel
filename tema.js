// Tema da tela: escuro ("Pôr do sol", o padrão) ou claro (para o sol forte).
// Carregado no <head> de todas as páginas, antes de a página aparecer, para não "piscar".
// A escolha fica só neste aparelho (localStorage), sem passar pelo servidor.
(function () {
  var CHAVE = 'pdv-tema';
  var html = document.documentElement;

  function lerSalvo() {
    try { return localStorage.getItem(CHAVE) === 'claro' ? 'claro' : 'escuro'; } catch (e) { return 'escuro'; }
  }

  function atualizarBotao(botao) {
    var escuro = html.dataset.tema === 'escuro';
    botao.textContent = escuro ? '☀️' : '🌙';
    botao.setAttribute('aria-label', escuro ? 'Mudar para o tema claro' : 'Mudar para o tema escuro');
    botao.setAttribute('title', escuro ? 'Tela clara (para o sol)' : 'Tela escura');
  }

  function criarBotao() {
    var botao = document.createElement('button');
    botao.id = 'botao-tema';
    botao.className = 'botao-tema';
    botao.type = 'button';
    botao.addEventListener('click', function () {
      html.dataset.tema = html.dataset.tema === 'escuro' ? 'claro' : 'escuro';
      try { localStorage.setItem(CHAVE, html.dataset.tema); } catch (e) { /* sem armazenamento: vale só até recarregar */ }
      atualizarBotao(botao);
    });
    atualizarBotao(botao);
    document.body.appendChild(botao);
    // Outra aba deste aparelho trocou o tema: esta acompanha na hora
    addEventListener('storage', function (e) {
      if (e.key !== CHAVE) return;
      html.dataset.tema = e.newValue === 'claro' ? 'claro' : 'escuro';
      atualizarBotao(botao);
    });
  }

  html.dataset.tema = lerSalvo();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', criarBotao);
  else criarBotao();
})();
