// Aplica o app web (PWA) sobre o SEU projeto, sem substituir arquivos: só acrescenta o que falta.
// Uso (na pasta do projeto, a que tem o server.js):  node aplicar-pwa.js
// Pode rodar mais de uma vez: o que já estiver aplicado é ignorado.
const fs = require('fs');
const path = require('path');

const TAGS = [
    '    <meta name="theme-color" content="#0a0a0c">',
    '    <link rel="manifest" href="/manifest.webmanifest">',
    '    <link rel="icon" type="image/png" href="/icons/favicon.png">',
    '    <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">',
    '    <meta name="mobile-web-app-capable" content="yes">',
    '    <meta name="apple-mobile-web-app-capable" content="yes">',
    '    <meta name="apple-mobile-web-app-title" content="DEVES">',
    '    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">',
    '    <script src="/js/pwa.js" defer></script>'
];

const ROTA = [
    '// Service worker do app web (PWA): sempre revalidado, para atualizações chegarem na hora',
    "app.get('/sw.js', (req, res) => {",
    "    res.set('Cache-Control', 'no-cache');",
    "    res.type('application/javascript');",
    "    res.sendFile(path.join(__dirname, 'web', 'pages', 'sw.js'));",
    '});',
    ''
];

function ler(arquivo) {
    const bruto = fs.readFileSync(arquivo, 'utf8');
    const eol = bruto.includes('\r\n') ? '\r\n' : '\n';
    return { texto: bruto.replace(/\r\n/g, '\n'), eol };
}
function gravar(arquivo, texto, eol) {
    fs.writeFileSync(arquivo, eol === '\r\n' ? texto.replace(/\n/g, '\r\n') : texto, 'utf8');
}

let erros = 0;
const base = __dirname;

// 1) páginas HTML
for (const nome of ['login', 'register', 'dashboard', 'play', 'offline']) {
    const arq = path.join(base, 'web', 'pages', nome + '.html');
    if (!fs.existsSync(arq)) { console.log(`- ${nome}.html: não encontrado (pulado)`); if (nome !== 'offline') erros++; continue; }
    const { texto, eol } = ler(arq);
    if (texto.includes('/manifest.webmanifest')) { console.log(`= ${nome}.html: já aplicado`); continue; }
    if (!texto.includes('</head>')) { console.log(`! ${nome}.html: sem </head>, ajuste manualmente`); erros++; continue; }
    gravar(arq, texto.replace('</head>', TAGS.join('\n') + '\n</head>'), eol);
    console.log(`+ ${nome}.html: tags do app adicionadas`);
}

// 2) rota do service worker no server.js
const srv = path.join(base, 'server.js');
{
    const { texto, eol } = ler(srv);
    if (texto.includes("'/sw.js'")) console.log('= server.js: já aplicado');
    else {
        const alvo = /^app\.use\(express\.static\(path\.join\(__dirname, 'web', 'pages'\)\)\);$/m;
        if (!alvo.test(texto)) { console.log("! server.js: não achei a linha app.use(express.static(... 'web', 'pages' ...)). Cole a rota /sw.js antes dela manualmente."); erros++; }
        else { gravar(srv, texto.replace(alvo, ROTA.join('\n') + '\n$&'), eol); console.log('+ server.js: rota /sw.js adicionada'); }
    }
}

for (const f of ['web/pages/manifest.webmanifest', 'web/pages/sw.js', 'web/js/pwa.js', 'web/pages/icons/icon-192.png']) {
    if (!fs.existsSync(path.join(base, f))) { console.log(`! faltando arquivo: ${f}`); erros++; }
}
console.log(erros ? `\nTerminou com ${erros} aviso(s) acima.` : '\nPronto! Reinicie o servidor (npm start).');
