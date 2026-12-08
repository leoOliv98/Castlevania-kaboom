// DEVES como app web (PWA): registra o service worker e cuida da instalação.
// Qualquer elemento com o atributo data-instalar-app vira um botão "Baixar/Instalar app".
// Nas páginas sem esse botão, aparece um botão flutuante quando o navegador permitir instalar (exceto no jogo).
(function () {
    'use strict';

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
        window.addEventListener('load', function () {
            navigator.serviceWorker.register('/sw.js').catch(function (erro) {
                console.warn('Service worker não registrado:', erro);
            });
        });
    }

    var emApp = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    var eventoInstalacao = null;
    var ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
    var ehEdge = /edg\//i.test(navigator.userAgent);
    var botaoFlutuante = null;

    function passoAPasso() {
        if (ehIOS) return 'Para instalar no iPhone/iPad: toque em Compartilhar (quadrado com seta) e depois em "Adicionar à Tela de Início".';
        if (ehEdge) return 'Para instalar: abra o menu ⋯ do navegador → Aplicativos → "Instalar este site como um aplicativo".';
        return 'Para instalar: clique no ícone de instalar na barra de endereço (à direita) ou abra o menu ⋮ → "Transmitir, salvar e compartilhar" → "Instalar página como app".\n\nSe não aparecer, confira se está em localhost ou HTTPS e recarregue com Ctrl + Shift + R.';
    }

    function instalar() {
        if (eventoInstalacao) {
            var ev = eventoInstalacao;
            eventoInstalacao = null;
            ev.prompt();
            ev.userChoice.then(function () { atualizarBotoes(); });
        } else {
            diagnosticar().then(function (motivos) {
                alert((motivos.length ? 'O navegador ainda não liberou a instalação automática:\n- ' + motivos.join('\n- ') + '\n\n' : 'O navegador não liberou a instalação automática neste momento.\n\n') + passoAPasso());
            });
        }
    }

    // Descobre por que o navegador não ofereceu a instalação (mostrado no aviso do botão).
    function diagnosticar() {
        var motivos = [];
        var seguro = location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1';
        if (!seguro) motivos.push('o endereço precisa ser localhost ou HTTPS (agora: ' + location.origin + ')');
        if (!('serviceWorker' in navigator)) motivos.push('este navegador não suporta service worker');
        var tarefas = [];
        if (seguro && 'serviceWorker' in navigator) {
            tarefas.push(navigator.serviceWorker.getRegistration().then(function (r) {
                if (!r) motivos.push('o service worker (/sw.js) não está registrado: confira se o arquivo web/pages/sw.js existe e recarregue com Ctrl + Shift + R');
            }));
        }
        tarefas.push(fetch('/manifest.webmanifest', { cache: 'no-store' }).then(function (r) {
            if (!r.ok) { motivos.push('/manifest.webmanifest não foi encontrado (arquivo web/pages/manifest.webmanifest)'); return null; }
            return r.json();
        }).then(function (m) {
            if (!m) return;
            return Promise.all((m.icons || []).map(function (ic) {
                return fetch(ic.src, { cache: 'no-store' }).then(function (r) { if (!r.ok) motivos.push('ícone não encontrado: ' + ic.src); }).catch(function () {});
            }));
        }).catch(function () { motivos.push('o manifesto está com formato inválido'); }));
        return Promise.all(tarefas).then(function () {
            if (!motivos.length) motivos.push('se o app já foi instalado antes, ou se a janela de instalação foi fechada há pouco, o Chrome/Edge não oferece de novo: abra chrome://apps (ou edge://apps) para ver/desinstalar, ou espere um pouco');
            return motivos;
        });
    }

    function botoesDaPagina() { return document.querySelectorAll('[data-instalar-app]'); }

    function atualizarBotoes() {
        botoesDaPagina().forEach(function (b) { b.style.display = emApp ? 'none' : ''; });
        if (botaoFlutuante && (emApp || botoesDaPagina().length)) { botaoFlutuante.remove(); botaoFlutuante = null; }
    }

    function criarFlutuante() {
        if (emApp || botaoFlutuante || botoesDaPagina().length) return;
        if (location.pathname.indexOf('/play.html') === 0) return;   // não cobre a tela do jogo
        botaoFlutuante = document.createElement('button');
        botaoFlutuante.type = 'button';
        botaoFlutuante.textContent = '📲 Instalar app';
        botaoFlutuante.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:9999;padding:10px 16px;' +
            'background:#161513;color:#e8d08b;border:2px solid #c2a353;border-radius:6px;' +
            'font:600 14px Cinzel,serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.6);';
        botaoFlutuante.addEventListener('click', instalar);
        document.body.appendChild(botaoFlutuante);
    }

    window.addEventListener('beforeinstallprompt', function (evento) {
        evento.preventDefault();                  // guarda o pedido para usar no clique
        eventoInstalacao = evento;
        criarFlutuante();
    });

    window.addEventListener('appinstalled', function () { emApp = true; eventoInstalacao = null; atualizarBotoes(); });

    document.addEventListener('DOMContentLoaded', function () {
        botoesDaPagina().forEach(function (b) { b.addEventListener('click', instalar); });
        atualizarBotoes();
    });
})();
