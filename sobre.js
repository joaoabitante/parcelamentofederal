(function () {
  'use strict';
  var KEY = 'elisao.tema';
  var btn = document.getElementById('btn-tema');
  function apply(tema) {
    if (tema) document.documentElement.setAttribute('data-tema', tema);
    else document.documentElement.removeAttribute('data-tema');
    var escuro = tema === 'escuro' ||
      (tema !== 'claro' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    btn.textContent = escuro ? '☀️ Claro' : '🌙 Escuro';
    btn.setAttribute('aria-pressed', String(escuro));
  }
  var salvo = '';
  try { salvo = localStorage.getItem(KEY) || ''; } catch (e) {}
  apply(salvo);
  btn.addEventListener('click', function () {
    var atual = document.documentElement.getAttribute('data-tema');
    var escuroAgora = atual === 'escuro' ||
      (atual !== 'claro' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    var novo = escuroAgora ? 'claro' : 'escuro';
    try { localStorage.setItem(KEY, novo); } catch (e) {}
    apply(novo);
  });
})();
