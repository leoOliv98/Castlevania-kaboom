// Service worker do DEVES (app web instalável).
// - Nunca intercepta a API (/api/*): login, sessão, ranking, amigos e troféus sempre vão ao servidor.
// - Código e páginas (html/js/css/mapas): rede primeiro, cache só como reserva (você sempre recebe a versão atual).
// - Imagens, sons e fontes: respondem do cache e se atualizam em segundo plano (carregamento rápido).
// Ao mudar este arquivo, aumente VERSAO para limpar os caches antigos.
const VERSAO = 'deves-v1';
const CACHE_APP = `${VERSAO}-app`;
const CACHE_MIDIA = `${VERSAO}-midia`;
const PAGINA_OFFLINE = '/offline.html';

const PRE_CACHE = [
  PAGINA_OFFLINE, '/manifest.webmanifest', '/css/portal.css', '/css/game-container.css',
  '/icons/icon-192.png', '/icons/icon-512.png', '/icons/favicon.png'
];

const EXT_MIDIA = /\.(png|jpe?g|gif|webp|svg|mp3|ogg|wav|woff2?|ttf|otf)$/i;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_APP).then((cache) => cache.addAll(PRE_CACHE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(chaves.filter((c) => !c.startsWith(VERSAO)).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

async function redePrimeiro(request, nomeCache) {
  const cache = await caches.open(nomeCache);
  try {
    const resposta = await fetch(request);
    if (resposta && resposta.ok) cache.put(request, resposta.clone());
    return resposta;
  } catch (erro) {
    const guardada = await cache.match(request);
    if (guardada) return guardada;
    throw erro;
  }
}

async function guardadoEAtualiza(request, nomeCache) {
  const cache = await caches.open(nomeCache);
  const guardada = await cache.match(request);
  const atualizacao = fetch(request)
    .then((resposta) => { if (resposta && resposta.ok) cache.put(request, resposta.clone()); return resposta; })
    .catch(() => null);
  return guardada || (await atualizacao) || Response.error();
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  if (request.headers.has('range')) return;          // áudio em partes: deixa o navegador resolver
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;     // ex.: Kaboom no unpkg segue direto pela rede
  if (url.pathname.startsWith('/api/')) return;        // dados do jogo nunca passam pelo cache

  if (request.mode === 'navigate') {
    event.respondWith(
      redePrimeiro(request, CACHE_APP).catch(() => caches.match(PAGINA_OFFLINE))
    );
    return;
  }
  if (EXT_MIDIA.test(url.pathname)) {
    event.respondWith(guardadoEAtualiza(request, CACHE_MIDIA));
    return;
  }
  event.respondWith(redePrimeiro(request, CACHE_APP));
});
