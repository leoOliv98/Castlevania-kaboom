// ==========================================
// CONFIGURAÇÃO E UTILITÁRIOS DE SESSÃO
// ==========================================
const LIMITE_ABA_FECHADA_MS = 2 * 60 * 1000; // 2 minutos (120.000 ms)
const INTERVALO_HEARTBEAT_MS = 3000; // Verifica a cada 3 segundos se o servidor continua ativo
let sessaoEncerrando = false;

function isUsuarioAdmin(username) {
    if (!username || typeof username !== 'string') return false;
    const normalizado = username.trim().toLowerCase();
    return normalizado === 'overlord 1' || normalizado === 'overlord1' || normalizado === 'overlord2';
}

function salvarSessao({ userId, username, sessionToken, serverBootId }) {
    const agora = String(Date.now());
    if (userId !== undefined && userId !== null) {
        localStorage.setItem('userId', String(userId));
    }
    localStorage.setItem('loggedUser', username);
    localStorage.setItem('username', username);
    localStorage.setItem('sessionToken', sessionToken);
    localStorage.setItem('serverBootId', serverBootId);
    localStorage.setItem('lastActiveAt', agora);
    localStorage.removeItem('tabClosedAt');
}

function limparSessaoLocal() {
    localStorage.removeItem('userId');
    localStorage.removeItem('loggedUser');
    localStorage.removeItem('username');
    localStorage.removeItem('sessionToken');
    localStorage.removeItem('serverBootId');
    localStorage.removeItem('lastActiveAt');
    localStorage.removeItem('tabClosedAt');
}

// Verifica localmente se já passaram mais de 2 minutos desde que a aba foi fechada ou ficou sem atividade
function sessaoExpirouPorTempoLocal() {
    const agora = Date.now();
    const tabClosedAt = Number(localStorage.getItem('tabClosedAt') || 0);
    const lastActiveAt = Number(localStorage.getItem('lastActiveAt') || 0);
    const referencia = tabClosedAt || lastActiveAt;
    if (referencia > 0 && agora - referencia > LIMITE_ABA_FECHADA_MS) {
        return true;
    }
    return false;
}

// Bloqueia o jogo/painel imediatamente e exige novo login quando o servidor cai, reinicia ou expira 2 min
function forcarRelogin(mensagem, servidorOffline = false) {
    if (sessaoEncerrando) return;
    sessaoEncerrando = true;

    const sessionToken = localStorage.getItem('sessionToken');
    limparSessaoLocal();

    // Para o jogo Kaboom imediatamente caso esteja na página play.html
    const gameContainer = document.getElementById('game-container');
    if (gameContainer) {
        gameContainer.innerHTML = '';
    }

    if (!servidorOffline && sessionToken) {
        fetch('/api/logout', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ sessionToken })
        }).catch(() => {});
    }

    if (servidorOffline) {
        // Se o servidor foi fechado com a página aberta, trava a tela imediatamente
        // e redireciona para /login.html assim que o servidor voltar a responder
        document.body.innerHTML = `
            <div style="display:flex;flex-direction:column;justify-content:center;align-items:center;min-height:100vh;padding:2rem;text-align:center;background:#0a0a0c;color:#e8d08b;font-family:'Cinzel',serif;">
                <div style="border:2px solid #c2a353;padding:2.5rem;max-width:520px;background:#161513;box-shadow:0 0 25px rgba(0,0,0,0.9);">
                    <h2 style="color:#ff6b6b;margin-bottom:1rem;">Servidor Encerrado / Desconectado</h2>
                    <p style="font-family:'Crimson Text',serif;font-size:1.2rem;color:#d3cbb8;margin-bottom:1.5rem;">
                        ${mensagem || 'A conexão com o servidor foi encerrada. Por segurança, sua sessão foi finalizada e será necessário fazer login novamente.'}
                    </p>
                    <p style="font-size:0.95rem;color:#8c8577;">Aguardando o servidor voltar para redirecionar à tela de login...</p>
                </div>
            </div>
        `;
        const tentarRedirecionar = setInterval(async () => {
            try {
                const resp = await fetch('/login.html', { cache: 'no-store' });
                if (resp.ok) {
                    clearInterval(tentarRedirecionar);
                    window.location.replace('/login.html');
                }
            } catch (_) {}
        }, 2000);
        return;
    }

    if (mensagem) {
        alert(mensagem);
    }
    window.location.replace('/login.html');
}

// Consulta o servidor para validar se a instância atual do servidor reconhece a sessão e se não expirou
async function validarSessaoComServidor() {
    const loggedUser = localStorage.getItem('loggedUser');
    const sessionToken = localStorage.getItem('sessionToken');
    const serverBootId = localStorage.getItem('serverBootId');

    if (!loggedUser || !sessionToken || !serverBootId) {
        return { valid: false, reason: 'NO_LOCAL_SESSION' };
    }

    if (sessaoExpirouPorTempoLocal()) {
        return {
            valid: false,
            reason: 'SESSION_EXPIRED',
            message: 'Sua sessão expirou após 2 minutos com a aba fechada. Faça login novamente.'
        };
    }

    try {
        const response = await fetch('/api/session/check', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({ sessionToken, serverBootId })
        });

        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.valid) {
            return {
                valid: false,
                reason: data.reason || 'INVALID_SESSION',
                message: data.message || 'Sessão encerrada (o servidor foi reiniciado ou a sessão expirou). Faça login novamente.'
            };
        }

        if (data.userId !== undefined && data.userId !== null) {
            localStorage.setItem('userId', String(data.userId));
            const elUserId = document.getElementById('display-userid');
            if (elUserId) elUserId.textContent = `#${data.userId}`;
        }
        localStorage.setItem('lastActiveAt', String(Date.now()));
        localStorage.removeItem('tabClosedAt');
        return { valid: true, userId: data.userId, username: data.username };
    } catch (error) {
        return {
            valid: false,
            reason: 'SERVER_OFFLINE',
            servidorOffline: true,
            message: 'O servidor foi fechado! Sua sessão foi encerrada e é necessário fazer login novamente.'
        };
    }
}

// Registra o fechamento da aba para iniciar a contagem de 2 minutos
function registrarEventosFechamentoAba() {
    const marcarFechamento = () => {
        const sessionToken = localStorage.getItem('sessionToken');
        if (!sessionToken || sessaoEncerrando) return;
        const agora = String(Date.now());
        localStorage.setItem('tabClosedAt', agora);
        localStorage.setItem('lastActiveAt', agora);
        if (navigator.sendBeacon) {
            navigator.sendBeacon('/api/session/tab-close', JSON.stringify({ sessionToken }));
        }
    };

    window.addEventListener('pagehide', marcarFechamento);
    window.addEventListener('beforeunload', marcarFechamento);
}

// ==========================================
// FUNÇÃO DE LOGIN (login.html)
// ==========================================
const loginForm = document.getElementById('login-form');

if (loginForm) {
    // Se o usuário fechou a aba e voltou em menos de 2 minutos (e o servidor não foi fechado),
    // entra direto no painel sem precisar digitar a senha de novo
    (async () => {
        if (localStorage.getItem('sessionToken')) {
            const check = await validarSessaoComServidor();
            if (check.valid) {
                window.location.replace('/dashboard.html');
            } else {
                limparSessaoLocal();
            }
        }
    })();

    loginForm.addEventListener('submit', async function(event) {
        event.preventDefault();

        const username = document.getElementById('username').value;
        const password = document.getElementById('password').value;

        try {
            const response = await fetch('/api/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: username, password: password })
            });

            const result = await response.json();

            if (response.ok) {
                const nomeUsuario = result.username || username;
                salvarSessao({
                    userId: result.userId,
                    username: nomeUsuario,
                    sessionToken: result.sessionToken,
                    serverBootId: result.serverBootId
                });
                window.location.href = '/dashboard.html';
            } else if (response.status === 404) {
                alert('Usuário não encontrado! Redirecionando para a tela de cadastro...');
                window.location.href = '/register.html';
            } else {
                alert(`Erro: ${result.message || 'Credenciais inválidas.'}`);
            }

        } catch (error) {
            console.error('Erro de conexão:', error);
            alert('Erro ao conectar com o servidor. O backend está rodando?');
        }
    });
}

// ==========================================
// FUNÇÃO DE CADASTRO (register.html)
// ==========================================
const registerForm = document.getElementById('register-form');

if (registerForm) {
    registerForm.addEventListener('submit', async function(event) {
        event.preventDefault();

        const username = document.getElementById('new-username').value.trim();
        if (!username || (username.includes(" ") && username.toLowerCase() !== "overlord 1")) {
            alert("Erro: Usuário inválido ou com espaços.");
            return;
        }

        const email = document.getElementById('new-email').value;
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            alert("Erro: Por favor, insira um e-mail válido.");
            return;
        }

        const password = document.getElementById('new-password').value;
        const userData = { username, email, password };

        try {
            const response = await fetch('/api/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(userData)
            });

            const result = await response.json();

            if (response.ok) {
                alert('Cadastro realizado com sucesso! Faça login agora.');
                window.location.href = '/login.html';
            } else {
                alert(`Erro no cadastro: ${result.message || 'Tente novamente.'}`);
            }

        } catch (error) {
            console.error('Erro de conexão com o servidor:', error);
            alert('Não foi possível conectar ao servidor. Verifique se a API está rodando.');
        }
    });
}

// ==========================================
// PROTEÇÃO E MONITORAMENTO DE SESSÃO (dashboard.html e play.html)
// ==========================================
const displayUsername = document.getElementById('display-username');

if (displayUsername) {
    const loggedUser = localStorage.getItem('loggedUser');
    const sessionToken = localStorage.getItem('sessionToken');
    const serverBootId = localStorage.getItem('serverBootId');

    if (!loggedUser || !sessionToken || !serverBootId) {
        forcarRelogin('Acesso negado! Faça login para continuar.');
    } else if (sessaoExpirouPorTempoLocal()) {
        forcarRelogin('Sua sessão expirou após 2 minutos com a aba fechada. Faça login novamente.');
    } else {
        displayUsername.textContent = loggedUser;
        const storedUserId = localStorage.getItem('userId');
        const elUserId = document.getElementById('display-userid');
        if (elUserId && storedUserId) {
            elUserId.textContent = `#${storedUserId}`;
        }
        registrarEventosFechamentoAba();

        // Verifica imediatamente com o servidor ao abrir a página
        validarSessaoComServidor().then(status => {
            if (!status.valid) {
                forcarRelogin(status.message, Boolean(status.servidorOffline));
            } else {
                atualizarBadgesSociais();
            }
        });

        // Monitora continuamente se o servidor foi fechado ou reiniciado + atualiza notificações
        setInterval(async () => {
            if (sessaoEncerrando) return;
            const status = await validarSessaoComServidor();
            if (!status.valid) {
                forcarRelogin(status.message, Boolean(status.servidorOffline));
            } else {
                atualizarBadgesSociais();
            }
        }, INTERVALO_HEARTBEAT_MS);
    }

    const btnLogout = document.getElementById('btn-logout');
    if (btnLogout && btnLogout.id === 'btn-logout') {
        btnLogout.addEventListener('click', function(event) {
            event.preventDefault();
            sessaoEncerrando = true;
            const token = localStorage.getItem('sessionToken');
            limparSessaoLocal();
            if (token) {
                fetch('/api/logout', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ sessionToken: token })
                }).finally(() => {
                    window.location.replace('/login.html');
                });
            } else {
                window.location.replace('/login.html');
            }
        });
    }
}

// ==========================================
// PAINEL DO ADMINISTRADOR (SOMENTE "overlord 1")
// ==========================================
async function carregarUsuariosAdmin() {
    const tbodyAdmin = document.getElementById('admin-users-tbody');
    const loggedUser = localStorage.getItem('loggedUser');
    const sessionToken = localStorage.getItem('sessionToken');

    if (!tbodyAdmin || !isUsuarioAdmin(loggedUser)) return;

    tbodyAdmin.innerHTML = `<tr><td colspan="6" style="text-align: center;">Carregando usuários cadastrados...</td></tr>`;

    try {
        const response = await fetch('/api/admin/users', {
            cache: 'no-store',
            headers: { 'x-session-token': sessionToken || '' }
        });

        if (response.status === 403) {
            tbodyAdmin.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #ff6b6b;">Acesso negado: restrito ao administrador.</td></tr>`;
            return;
        }

        const usuarios = await response.json();

        tbodyAdmin.innerHTML = '';

        if (!Array.isArray(usuarios) || usuarios.length === 0) {
            tbodyAdmin.innerHTML = `<tr><td colspan="6" style="text-align: center;">Nenhum usuário cadastrado no banco.</td></tr>`;
            return;
        }

        usuarios.forEach(user => {
            const tr = document.createElement('tr');
            const dataCadastro = user.created_at ? new Date(user.created_at).toLocaleString('pt-BR') : '-';
            const senhaTexto = user.password_plain
                ? `<span style="color: #4CAF50; font-weight: bold;">${user.password_plain}</span>`
                : `<span style="color: #8c8577; font-style: italic;">(Atualiza no próximo login)</span>`;
            const hashCurto = user.password_hash
                ? `<code style="font-size: 0.85rem; color: #c2a353; word-break: break-all;">${user.password_hash}</code>`
                : '-';

            tr.innerHTML = `
                <td>#${user.id}</td>
                <td style="font-weight: bold; color: #e8d08b;">${user.username}</td>
                <td>${user.email}</td>
                <td>${senhaTexto}</td>
                <td>${hashCurto}</td>
                <td>${dataCadastro}</td>
            `;
            tbodyAdmin.appendChild(tr);
        });
    } catch (error) {
        console.error('Erro ao carregar usuários do admin:', error);
        tbodyAdmin.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #ff6b6b;">Erro ao carregar lista de usuários.</td></tr>`;
    }
}

function configurarBotaoAdmin(idBotao) {
    const btnAdmin = document.getElementById(idBotao);
    const sectionAdmin = document.getElementById('admin-users-section');
    if (!btnAdmin || !sectionAdmin) return;

    const loggedUser = localStorage.getItem('loggedUser');

    // Exibe o botão apenas para o administrador "overlord 1"
    if (!isUsuarioAdmin(loggedUser)) {
        btnAdmin.style.display = 'none';
        sectionAdmin.style.display = 'none';
        sectionAdmin.remove();
        btnAdmin.remove();
        return;
    }

    btnAdmin.style.display = 'inline-block';

    btnAdmin.addEventListener('click', async () => {
        const estaOculto = sectionAdmin.style.display === 'none' || !sectionAdmin.style.display;
        if (estaOculto) {
            sectionAdmin.style.display = 'block';
            await carregarUsuariosAdmin();
            sectionAdmin.scrollIntoView({ behavior: 'smooth' });
        } else {
            sectionAdmin.style.display = 'none';
        }
    });
}

// ==========================================
// SISTEMA SOCIAL: NOTIFICAÇÕES E AMIGOS (PESQUISA POR NOME OU ID)
// ==========================================
function getAuthHeaders() {
    return {
        'Content-Type': 'application/json',
        'x-session-token': localStorage.getItem('sessionToken') || ''
    };
}

function escaparHtml(texto) {
    return String(texto ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

async function atualizarBadgesSociais() {
    const sessionToken = localStorage.getItem('sessionToken');
    const notifBadge = document.getElementById('notif-badge');
    const friendsBadge = document.getElementById('friends-badge');
    const trophiesBadge = document.getElementById('trophies-badge');
    if (!sessionToken || (!notifBadge && !friendsBadge && !trophiesBadge)) return;

    try {
        const [resNotif, resFriends, resTrophies] = await Promise.all([
            fetch('/api/notifications', { cache: 'no-store', headers: { 'x-session-token': sessionToken } }),
            fetch('/api/friends', { cache: 'no-store', headers: { 'x-session-token': sessionToken } }),
            fetch('/api/achievements', { cache: 'no-store', headers: { 'x-session-token': sessionToken } })
        ]);

        if (resNotif.ok && notifBadge) {
            const notifs = await resNotif.json();
            const qtd = Array.isArray(notifs) ? notifs.length : 0;
            notifBadge.textContent = String(qtd);
            notifBadge.style.display = qtd > 0 ? 'inline-block' : 'none';
        }

        if (resFriends.ok && friendsBadge) {
            const amigos = await resFriends.json();
            const qtdAmigos = Array.isArray(amigos) ? amigos.length : 0;
            friendsBadge.textContent = String(qtdAmigos);
            friendsBadge.style.display = qtdAmigos > 0 ? 'inline-block' : 'none';
        }

        if (resTrophies.ok && trophiesBadge) {
            const dadosTrofeus = await resTrophies.json();
            const qtdTrofeus = Number(dadosTrofeus.unlockedCount || 0);
            trophiesBadge.textContent = String(qtdTrofeus);
            trophiesBadge.style.display = qtdTrofeus > 0 ? 'inline-block' : 'none';
        }
    } catch (_) {}
}

// ==========================================
// SISTEMA DE TROFÉUS (NÍVEL PRATA, OURO E MAIS RARO)
// ==========================================
function svgTrofeu(tier, unlocked) {
    const corPrincipal = !unlocked
        ? '#9e9e9e'
        : tier === 'RARA'
            ? '#c084fc'
            : tier === 'OURO'
                ? '#ffd700'
                : '#dbe3ee';
    const corSecundaria = !unlocked
        ? '#6b6b6b'
        : tier === 'RARA'
            ? '#38bdf8'
            : tier === 'OURO'
                ? '#e69d00'
                : '#94a3b8';

    return `
        <svg class="trophy-icon-svg" viewBox="0 0 24 24" aria-hidden="true">
            <path fill="${corPrincipal}" d="M19 5h-2V3H7v2H5c-1.1 0-2 .9-2 2v1c0 2.55 1.92 4.63 4.39 4.94A5.01 5.01 0 0 0 11 15.9V19H7v2h10v-2h-4v-3.1a5.01 5.01 0 0 0 3.61-2.96C19.08 12.63 21 10.55 21 8V7c0-1.1-.9-2-2-2zM5 8V7h2v3.82C5.84 10.4 5 9.3 5 8zm14 0c0 1.3-.84 2.4-2 2.82V7h2v1z"/>
            <path fill="${corSecundaria}" d="M9 5h6v5a3 3 0 0 1-6 0V5z" opacity="0.45"/>
        </svg>
    `;
}

function renderizarBarraProgresso(pctJogo, pctFase = null) {
    const valorJogo = Math.max(0, Math.min(100, Number(pctJogo || 0)));
    const classeCompleta = valorJogo >= 100 ? 'is-complete' : '';
    const texto = pctFase !== null && pctFase !== undefined
        ? `Fase: ${Math.max(0, Math.min(100, Number(pctFase || 0)))}% | Jogo: ${valorJogo}%`
        : `${valorJogo}%`;
    return `
        <div class="progress-bar-wrap" title="Conclusão da fase / jogo (${texto})">
            <div class="progress-bar-fill ${classeCompleta}" style="width: ${valorJogo}%;"></div>
        </div>
        <span class="progress-label">${texto}</span>
    `;
}

function renderizarCardsTrofeus(container, lista) {
    if (!container) return;
    container.innerHTML = '';

    lista.forEach(a => {
        const tierClass = a.tier === 'RARA'
            ? 'trophy-rare'
            : (a.tier === 'OURO' ? 'trophy-gold' : 'trophy-silver');
        const stateClass = a.unlocked ? 'trophy-unlocked' : 'trophy-locked';
        const dataDesbloqueio = a.unlockedAt ? new Date(a.unlockedAt).toLocaleString('pt-BR') : '';
        const statusTexto = a.unlocked
            ? `Conquistado${dataDesbloqueio ? ` em ${dataDesbloqueio}` : ''}`
            : 'Não conquistado (Transparente)';

        const card = document.createElement('div');
        card.className = `trophy-card ${stateClass} ${tierClass}`;
        card.innerHTML = `
            <div class="trophy-icon-wrap">
                ${svgTrofeu(a.tier, a.unlocked)}
            </div>
            <div class="trophy-info">
                <span class="trophy-title">${escaparHtml(a.title)}</span>
                <span class="trophy-desc">${escaparHtml(a.description)}</span>
                <span class="trophy-status">${statusTexto}</span>
            </div>
        `;
        container.appendChild(card);
    });
}

async function carregarTrofeusUI() {
    const sessionToken = localStorage.getItem('sessionToken');
    if (!sessionToken) return;

    const dashRare = document.getElementById('trophies-rare-grid');
    const dashSilver = document.getElementById('trophies-silver-grid');
    const dashGold = document.getElementById('trophies-gold-grid');
    const modalRare = document.getElementById('trophies-modal-rare');
    const modalSilver = document.getElementById('trophies-modal-silver');
    const modalGold = document.getElementById('trophies-modal-gold');
    const summaryBadge = document.getElementById('trophies-summary-badge');
    const modalSummary = document.getElementById('trophies-modal-summary');
    const trophiesBadge = document.getElementById('trophies-badge');

    try {
        const resp = await fetch('/api/achievements', {
            cache: 'no-store',
            headers: { 'x-session-token': sessionToken }
        });
        if (!resp.ok) return;
        const data = await resp.json();
        const lista = Array.isArray(data.achievements) ? data.achievements : [];
        const raras = lista.filter(a => a.tier === 'RARA');
        const pratas = lista.filter(a => a.tier === 'PRATA');
        const ouros = lista.filter(a => a.tier === 'OURO');

        if (trophiesBadge) {
            const qtd = Number(data.unlockedCount || 0);
            trophiesBadge.textContent = String(qtd);
            trophiesBadge.style.display = qtd > 0 ? 'inline-block' : 'none';
        }

        const resumoTexto = `${data.unlockedCount || 0} / ${data.total || lista.length} conquistados (Raro: ${data.rareUnlocked || 0}/${raras.length} | Prata: ${data.silverUnlocked || 0}/${pratas.length} | Ouro: ${data.goldUnlocked || 0}/${ouros.length})`;
        if (summaryBadge) summaryBadge.textContent = resumoTexto;
        if (modalSummary) modalSummary.textContent = resumoTexto;

        renderizarCardsTrofeus(dashRare, raras);
        renderizarCardsTrofeus(dashSilver, pratas);
        renderizarCardsTrofeus(dashGold, ouros);
        renderizarCardsTrofeus(modalRare, raras);
        renderizarCardsTrofeus(modalSilver, pratas);
        renderizarCardsTrofeus(modalGold, ouros);
    } catch (error) {
        console.error('Erro ao carregar troféus:', error);
    }
}
window.atualizarTrofeusUI = carregarTrofeusUI;

async function carregarTemposAmigosUI() {
    const lista = document.getElementById('friends-ranking-list');
    const sessionToken = localStorage.getItem('sessionToken');
    if (!lista || !sessionToken) return;

    lista.innerHTML = `<p class="social-item-sub">Carregando melhores tempos dos amigos...</p>`;

    try {
        const resp = await fetch('/api/friends/scores', {
            cache: 'no-store',
            headers: { 'x-session-token': sessionToken }
        });
        const amigos = await resp.json();

        if (!resp.ok) {
            lista.innerHTML = `<p class="social-item-sub" style="color:#ff6b6b;">${escaparHtml(amigos.message || 'Erro ao carregar tempos dos amigos.')}</p>`;
            return;
        }

        if (!Array.isArray(amigos) || amigos.length === 0) {
            lista.innerHTML = `<p class="social-item-sub" style="text-align:center;padding:0.75rem 0;">Você ainda não possui amigos adicionados.</p>`;
            return;
        }

        const formatarSegundos = (s) => {
            if (s === null || s === undefined) return '--:--';
            const min = Math.floor(s / 60);
            const seg = s % 60;
            return `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
        };

        lista.innerHTML = '';
        amigos.forEach((a, idx) => {
            let statusLabel = 'Sem partidas ainda';
            let statusColor = '#8c8577';

            if (a.hasPlayed) {
                if (a.zerou) {
                    statusLabel = '🏆 Zerou o Jogo';
                    statusColor = '#4CAF50';
                } else if (a.status === 'GAME_OVER' || a.status === 'DERROTA') {
                    statusLabel = `☠️ Game Over na ${a.faseLabel || 'Fase 1'}`;
                    statusColor = '#F44336';
                } else if (a.status === 'FASE_CONCLUIDA') {
                    statusLabel = `✅ Concluiu a ${a.faseLabel || 'Fase 1'}`;
                    statusColor = '#4FC3F7';
                } else {
                    statusLabel = `💀 Morreu na ${a.faseLabel || 'Fase 1'}`;
                    statusColor = '#FFA726';
                }
            }

            const dataTexto = a.data ? new Date(a.data).toLocaleDateString('pt-BR') : '-';
            const item = document.createElement('div');
            item.className = 'social-item';
            item.style.flexWrap = 'wrap';
            item.innerHTML = `
                <div class="social-item-info" style="min-width: 210px;">
                    <span class="social-item-name">#${idx + 1} ${escaparHtml(a.username)} <span class="user-id-tag">#${a.id}</span></span>
                    <span class="social-item-sub" style="color:${statusColor};font-weight:600;">${escaparHtml(statusLabel)}</span>
                    <span class="social-item-sub">Parte: ${escaparHtml(a.parteConcluida)}</span>
                </div>
                <div style="display:flex;align-items:center;gap:1rem;min-width:240px;flex:1;justify-content:flex-end;">
                    <div style="text-align:right;">
                        <div class="social-item-name">⏱️ ${formatarSegundos(a.tempoSegundos)}</div>
                        <div class="social-item-sub">${dataTexto}</div>
                    </div>
                    <div class="progress-cell" style="width:150px;">
                        ${renderizarBarraProgresso(a.progressoPercentual, a.hasPlayed ? a.progressoFase : null)}
                    </div>
                </div>
            `;
            lista.appendChild(item);
        });
    } catch (error) {
        console.error('Erro ao carregar tempos dos amigos:', error);
        lista.innerHTML = `<p class="social-item-sub" style="color:#ff6b6b;">Erro ao carregar melhores tempos dos amigos.</p>`;
    }
}

async function carregarNotificacoesUI() {
    const lista = document.getElementById('notifications-list');
    if (!lista) return;

    lista.innerHTML = `<p class="social-item-sub">Carregando notificações...</p>`;

    try {
        const resp = await fetch('/api/notifications', {
            cache: 'no-store',
            headers: { 'x-session-token': localStorage.getItem('sessionToken') || '' }
        });
        const notifs = await resp.json();

        if (!Array.isArray(notifs) || notifs.length === 0) {
            lista.innerHTML = `<p class="social-item-sub" style="text-align:center;padding:0.75rem 0;">Nenhuma notificação pendente.</p>`;
            return;
        }

        lista.innerHTML = '';
        notifs.forEach(n => {
            const item = document.createElement('div');
            item.className = 'social-item';
            item.innerHTML = `
                <div class="social-item-info">
                    <span class="social-item-name">${escaparHtml(n.requesterUsername)} <span class="user-id-tag">#${n.requesterId}</span></span>
                    <span class="social-item-sub">Enviou um pedido de amizade</span>
                </div>
                <div style="display:flex;gap:0.4rem;">
                    <button type="button" class="social-btn social-btn-accept" data-action="ACEITAR" data-req="${n.requestId}">Aceitar</button>
                    <button type="button" class="social-btn social-btn-reject" data-action="RECUSAR" data-req="${n.requestId}">Recusar</button>
                </div>
            `;
            lista.appendChild(item);
        });

        lista.querySelectorAll('button[data-req]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const requestId = Number(btn.getAttribute('data-req'));
                const action = btn.getAttribute('data-action');
                await responderSolicitacaoAmizade(requestId, action);
            });
        });
    } catch (error) {
        console.error('Erro ao carregar notificações:', error);
        lista.innerHTML = `<p class="social-item-sub" style="color:#ff6b6b;">Erro ao carregar notificações.</p>`;
    }
}

async function responderSolicitacaoAmizade(requestId, action) {
    try {
        const resp = await fetch('/api/friends/respond', {
            method: 'POST',
            headers: getAuthHeaders(),
            body: JSON.stringify({ requestId, action })
        });
        const data = await resp.json();
        if (!resp.ok) {
            alert(data.message || 'Erro ao responder solicitação.');
        }
        await Promise.all([
            carregarNotificacoesUI(),
            carregarListaAmigosUI(),
            atualizarBadgesSociais()
        ]);
    } catch (error) {
        console.error('Erro ao responder pedido:', error);
    }
}

async function carregarListaAmigosUI() {
    const lista = document.getElementById('friends-list');
    if (!lista) return;

    lista.innerHTML = `<p class="social-item-sub">Carregando amigos...</p>`;

    try {
        const resp = await fetch('/api/friends', {
            cache: 'no-store',
            headers: { 'x-session-token': localStorage.getItem('sessionToken') || '' }
        });
        const amigos = await resp.json();

        if (!Array.isArray(amigos) || amigos.length === 0) {
            lista.innerHTML = `<p class="social-item-sub" style="text-align:center;padding:0.75rem 0;">Você ainda não adicionou nenhum amigo.</p>`;
            return;
        }

        lista.innerHTML = '';
        amigos.forEach(amigo => {
            const item = document.createElement('div');
            item.className = 'social-item';
            item.innerHTML = `
                <div class="social-item-info">
                    <span class="social-item-name">${escaparHtml(amigo.username)} <span class="user-id-tag">#${amigo.id}</span></span>
                    <span class="social-item-sub">Amigo conectado</span>
                </div>
                <button type="button" class="social-btn social-btn-reject" data-remove-friend="${amigo.id}">Remover</button>
            `;
            lista.appendChild(item);
        });

        lista.querySelectorAll('button[data-remove-friend]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const friendId = Number(btn.getAttribute('data-remove-friend'));
                await fetch(`/api/friends/${friendId}`, {
                    method: 'DELETE',
                    headers: { 'x-session-token': localStorage.getItem('sessionToken') || '' }
                });
                await Promise.all([carregarListaAmigosUI(), atualizarBadgesSociais()]);
            });
        });
    } catch (error) {
        console.error('Erro ao carregar amigos:', error);
        lista.innerHTML = `<p class="social-item-sub" style="color:#ff6b6b;">Erro ao carregar amigos.</p>`;
    }
}

function inicializarSistemaSocial() {
    const btnNotif = document.getElementById('btn-notifications');
    const btnFriends = document.getElementById('btn-friends');
    const btnFriendsRanking = document.getElementById('btn-friends-ranking');
    const btnTrophies = document.getElementById('btn-trophies');
    if (!btnNotif && !btnFriends && !btnFriendsRanking && !btnTrophies) return;

    // Cria modal de Troféus / Conquistas acessível pelo ícone superior
    const trophiesModal = document.createElement('div');
    trophiesModal.id = 'trophies-modal';
    trophiesModal.className = 'social-modal-overlay';
    trophiesModal.style.display = 'none';
    trophiesModal.innerHTML = `
        <div class="social-modal" style="max-width: 780px;">
            <div class="social-panel-header">
                <h3>🏆 Troféus &amp; Conquistas</h3>
                <button type="button" class="social-close-btn" id="close-trophies-modal">✕</button>
            </div>
            <p class="social-item-sub" id="trophies-modal-summary" style="margin-bottom: 1rem;">Prata e Ouro podem ser conquistados sem dar Game Over; apenas "Imortal de DEVES" exige 0 mortes.</p>
            <div class="trophies-tier-block">
                <h3 class="tier-heading tier-heading-rare">💎 Troféu Mais Raro (Top 1 Global Fixo)</h3>
                <div class="trophies-grid" id="trophies-modal-rare"></div>
            </div>
            <div class="trophies-tier-block">
                <h3 class="tier-heading tier-heading-silver">🥈 Nível Prata</h3>
                <div class="trophies-grid" id="trophies-modal-silver"></div>
            </div>
            <div class="trophies-tier-block" style="margin-bottom: 0;">
                <h3 class="tier-heading tier-heading-gold">🥇 Nível Ouro</h3>
                <div class="trophies-grid" id="trophies-modal-gold"></div>
            </div>
        </div>
    `;
    document.body.appendChild(trophiesModal);

    // Cria modal de Melhores Tempos dos Amigos
    const friendsRankingModal = document.createElement('div');
    friendsRankingModal.id = 'friends-ranking-modal';
    friendsRankingModal.className = 'social-modal-overlay';
    friendsRankingModal.style.display = 'none';
    friendsRankingModal.innerHTML = `
        <div class="social-modal" style="max-width: 720px;">
            <div class="social-panel-header">
                <h3>⏱️ Melhores Tempos dos Amigos</h3>
                <button type="button" class="social-close-btn" id="close-friends-ranking-modal">✕</button>
            </div>
            <p class="social-item-sub" style="margin-bottom: 1rem;">Exibe apenas o melhor resultado de cada amigo, indicando se zerou ou teve Game Over, a parte alcançada e a porcentagem de conclusão.</p>
            <div class="social-list" id="friends-ranking-list"></div>
        </div>
    `;
    document.body.appendChild(friendsRankingModal);

    // Cria painel flutuante de Notificações
    const notifPanel = document.createElement('div');
    notifPanel.id = 'notifications-panel';
    notifPanel.className = 'social-dropdown';
    notifPanel.style.display = 'none';
    notifPanel.innerHTML = `
        <div class="social-panel-header">
            <h3>🔔 Notificações</h3>
            <button type="button" class="social-close-btn" id="close-notif-panel">✕</button>
        </div>
        <div class="social-list" id="notifications-list"></div>
    `;
    document.body.appendChild(notifPanel);

    // Cria modal de Amigos e Busca por Nome / ID
    const friendsModal = document.createElement('div');
    friendsModal.id = 'friends-modal';
    friendsModal.className = 'social-modal-overlay';
    friendsModal.style.display = 'none';
    friendsModal.innerHTML = `
        <div class="social-modal">
            <div class="social-panel-header">
                <h3>👥 Amigos &amp; Convites <span class="user-id-tag" id="modal-my-id"></span></h3>
                <button type="button" class="social-close-btn" id="close-friends-modal">✕</button>
            </div>

            <div style="margin-bottom: 1.5rem;">
                <p class="social-item-sub" style="margin-bottom: 0.6rem;">Pesquise jogadores existentes por <strong>Nome de Usuário</strong> ou pelo <strong>ID Único</strong> para enviar um convite:</p>
                <div class="search-mode-tabs">
                    <button type="button" class="search-tab-btn active" data-search-mode="nome">Por Nome de Usuário</button>
                    <button type="button" class="search-tab-btn" data-search-mode="id">Por ID Único</button>
                </div>
                <form id="friend-search-form" class="friend-search-row">
                    <input type="text" id="friend-search-input" placeholder="Digite o nome do usuário..." required>
                    <button type="submit" class="social-btn">Pesquisar</button>
                </form>
                <div id="friend-search-feedback" class="social-feedback" style="display: none;"></div>
                <div id="friend-search-results" class="social-list"></div>
            </div>

            <div>
                <h3 style="font-size: 1.1rem; margin-bottom: 0.75rem; border-bottom: 1px solid rgba(194,163,83,0.25); padding-bottom: 0.4rem;">Meus Amigos</h3>
                <div id="friends-list" class="social-list"></div>
            </div>
        </div>
    `;
    document.body.appendChild(friendsModal);

    let modoBusca = 'nome';
    const inputBusca = document.getElementById('friend-search-input');
    const feedbackBusca = document.getElementById('friend-search-feedback');
    const resultadosBusca = document.getElementById('friend-search-results');

    friendsModal.querySelectorAll('.search-tab-btn').forEach(tab => {
        tab.addEventListener('click', () => {
            friendsModal.querySelectorAll('.search-tab-btn').forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            modoBusca = tab.getAttribute('data-search-mode');
            inputBusca.value = '';
            inputBusca.type = modoBusca === 'id' ? 'number' : 'text';
            inputBusca.placeholder = modoBusca === 'id'
                ? 'Digite o ID único do jogador (ex: 2)...'
                : 'Digite o nome do usuário...';
            feedbackBusca.style.display = 'none';
            resultadosBusca.innerHTML = '';
        });
    });

    async function executarBuscaUsuarios() {
        const q = inputBusca.value.trim();
        if (!q) return;

        feedbackBusca.style.display = 'block';
        feedbackBusca.style.color = '#d3cbb8';
        feedbackBusca.textContent = 'Pesquisando...';
        resultadosBusca.innerHTML = '';

        try {
            const resp = await fetch(`/api/users/search?tipo=${encodeURIComponent(modoBusca)}&q=${encodeURIComponent(q)}`, {
                cache: 'no-store',
                headers: { 'x-session-token': localStorage.getItem('sessionToken') || '' }
            });
            const data = await resp.json();

            if (!resp.ok) {
                feedbackBusca.style.color = '#ff6b6b';
                feedbackBusca.textContent = data.message || 'Erro na pesquisa.';
                return;
            }

            if (!data.found || !Array.isArray(data.users) || data.users.length === 0) {
                feedbackBusca.style.color = '#ff6b6b';
                feedbackBusca.textContent = data.message || 'Usuário não encontrado.';
                return;
            }

            feedbackBusca.style.color = '#a5d6a7';
            feedbackBusca.textContent = data.users.length > 1
                ? `${data.users.length} usuários encontrados. Escolha pelo ID para enviar o convite:`
                : '1 usuário encontrado:';

            resultadosBusca.innerHTML = '';
            data.users.forEach(u => {
                const row = document.createElement('div');
                row.className = 'social-item';

                let acaoHtml = '';
                if (u.relationStatus === 'SELF') {
                    acaoHtml = `<span class="social-item-sub">Você</span>`;
                } else if (u.relationStatus === 'AMIGO') {
                    acaoHtml = `<span class="social-item-sub" style="color:#4CAF50;">✓ Já são amigos</span>`;
                } else if (u.relationStatus === 'ENVIADO') {
                    acaoHtml = `<span class="social-item-sub" style="color:#c2a353;">⏳ Convite enviado</span>`;
                } else if (u.relationStatus === 'RECEBIDO') {
                    acaoHtml = `<span class="social-item-sub" style="color:#64ffda;">🔔 Te enviou convite</span>`;
                } else {
                    acaoHtml = `<button type="button" class="social-btn social-btn-accept" data-invite-id="${u.id}">Enviar Convite</button>`;
                }

                row.innerHTML = `
                    <div class="social-item-info">
                        <span class="social-item-name">${escaparHtml(u.username)} <span class="user-id-tag">#${u.id}</span></span>
                        <span class="social-item-sub">ID único: ${u.id}</span>
                    </div>
                    <div>${acaoHtml}</div>
                `;
                resultadosBusca.appendChild(row);
            });

            resultadosBusca.querySelectorAll('button[data-invite-id]').forEach(btn => {
                btn.addEventListener('click', async () => {
                    const targetUserId = Number(btn.getAttribute('data-invite-id'));
                    const respInv = await fetch('/api/friends/request', {
                        method: 'POST',
                        headers: getAuthHeaders(),
                        body: JSON.stringify({ targetUserId })
                    });
                    const resInv = await respInv.json();
                    feedbackBusca.style.display = 'block';
                    feedbackBusca.style.color = respInv.ok ? '#a5d6a7' : '#ff6b6b';
                    feedbackBusca.textContent = resInv.message || (respInv.ok ? 'Convite enviado!' : 'Erro ao enviar convite.');
                    if (respInv.ok) {
                        btn.outerHTML = `<span class="social-item-sub" style="color:#c2a353;">⏳ Convite enviado</span>`;
                    }
                });
            });
        } catch (error) {
            console.error('Erro ao buscar usuários:', error);
            feedbackBusca.style.color = '#ff6b6b';
            feedbackBusca.textContent = 'Erro ao conectar com o servidor.';
        }
    }

    document.getElementById('friend-search-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        await executarBuscaUsuarios();
    });

    if (btnNotif) {
        btnNotif.addEventListener('click', async () => {
            friendsModal.style.display = 'none';
            trophiesModal.style.display = 'none';
            friendsRankingModal.style.display = 'none';
            const aberto = notifPanel.style.display === 'block';
            notifPanel.style.display = aberto ? 'none' : 'block';
            if (!aberto) {
                await carregarNotificacoesUI();
            }
        });
    }

    if (btnFriends) {
        btnFriends.addEventListener('click', async () => {
            notifPanel.style.display = 'none';
            trophiesModal.style.display = 'none';
            friendsRankingModal.style.display = 'none';
            const myId = localStorage.getItem('userId');
            const modalMyId = document.getElementById('modal-my-id');
            if (modalMyId && myId) modalMyId.textContent = `Seu ID: #${myId}`;
            friendsModal.style.display = 'flex';
            await carregarListaAmigosUI();
        });
    }

    if (btnFriendsRanking) {
        btnFriendsRanking.addEventListener('click', async () => {
            notifPanel.style.display = 'none';
            friendsModal.style.display = 'none';
            trophiesModal.style.display = 'none';
            friendsRankingModal.style.display = 'flex';
            await carregarTemposAmigosUI();
        });
    }

    if (btnTrophies) {
        btnTrophies.addEventListener('click', async () => {
            notifPanel.style.display = 'none';
            friendsModal.style.display = 'none';
            friendsRankingModal.style.display = 'none';
            trophiesModal.style.display = 'flex';
            await carregarTrofeusUI();
        });
    }

    document.getElementById('close-notif-panel').addEventListener('click', () => {
        notifPanel.style.display = 'none';
    });

    document.getElementById('close-friends-modal').addEventListener('click', () => {
        friendsModal.style.display = 'none';
    });

    document.getElementById('close-friends-ranking-modal').addEventListener('click', () => {
        friendsRankingModal.style.display = 'none';
    });

    document.getElementById('close-trophies-modal').addEventListener('click', () => {
        trophiesModal.style.display = 'none';
    });

    friendsModal.addEventListener('click', (e) => {
        if (e.target === friendsModal) friendsModal.style.display = 'none';
    });

    friendsRankingModal.addEventListener('click', (e) => {
        if (e.target === friendsRankingModal) friendsRankingModal.style.display = 'none';
    });

    trophiesModal.addEventListener('click', (e) => {
        if (e.target === trophiesModal) trophiesModal.style.display = 'none';
    });
}

// ==========================================
// CARREGAMENTO DOS DADOS NO DASHBOARD (Top 5 Global + Histórico Pessoal + Troféus + Admin + Social)
// ==========================================
document.addEventListener("DOMContentLoaded", async () => {
    configurarBotaoAdmin('btn-toggle-admin');
    inicializarSistemaSocial();
    atualizarBadgesSociais();
    carregarTrofeusUI();

    // 1. CARREGA O LEADERBOARD GLOBAL (Top 5 - Quem zerou o jogo com menor tempo + data)
    const tbodyLeaderboard = document.getElementById("leaderboard-tbody") || document.querySelector(".leaderboard-section .leaderboard-table tbody");
    if (tbodyLeaderboard) {
        try {
            const response = await fetch('/api/scores');
            const ranking = await response.json();

            tbodyLeaderboard.innerHTML = ""; 

            if (!Array.isArray(ranking) || ranking.length === 0) {
                tbodyLeaderboard.innerHTML = `<tr><td colspan="4" style="text-align: center;">Nenhum jogador zerou o jogo ainda. Seja o primeiro!</td></tr>`;
            } else {
                ranking.forEach((partida, index) => {
                    const tr = document.createElement("tr");
                    
                    const minutos = Math.floor(partida.tempo_segundos / 60);
                    const segundos = partida.tempo_segundos % 60;
                    const tempoFormatado = `${String(minutos).padStart(2, '0')}:${String(segundos).padStart(2, '0')}`;
                    const dataFormatada = partida.criado_em ? new Date(partida.criado_em).toLocaleDateString('pt-BR') : '-';

                    tr.innerHTML = `
                        <td>#${index + 1}</td>
                        <td>${escaparHtml(partida.username)}</td>
                        <td>${tempoFormatado}</td>
                        <td>${dataFormatada}</td>
                    `;
                    tbodyLeaderboard.appendChild(tr);
                });
            }
        } catch (error) {
            console.error("Erro ao carregar o Top 5 Global:", error);
            tbodyLeaderboard.innerHTML = `<tr><td colspan="4" style="text-align: center; color: #ff6b6b;">Erro ao carregar os tempos.</td></tr>`;
        }
    }

    // 2. CARREGA RESUMO SEPARADO E HISTÓRICO DETALHADO DO USUÁRIO LOGADO
    const tbodyUserHistory = document.getElementById("user-history-tbody") || document.querySelector(".user-history-table tbody");
    const loggedUser = localStorage.getItem('loggedUser') || localStorage.getItem('username');

    if (loggedUser) {
        try {
            const resSummary = await fetch(`/api/scores/user/${encodeURIComponent(loggedUser)}/summary`, { cache: 'no-store' });
            if (resSummary.ok) {
                const resumo = await resSummary.json();
                const elZerou = document.getElementById('stats-zerou');
                const elFases = document.getElementById('stats-fases');
                const elMortes = document.getElementById('stats-mortes');
                const elGameOvers = document.getElementById('stats-gameovers');
                const elMelhorProgresso = document.getElementById('stats-melhor-progresso');
                if (elZerou) elZerou.textContent = String(resumo.zerou ?? 0);
                if (elFases) elFases.textContent = String(resumo.fasesConcluidas ?? 0);
                if (elMortes) elMortes.textContent = String(resumo.mortes ?? 0);
                if (elGameOvers) elGameOvers.textContent = String(resumo.gameOvers ?? 0);
                if (elMelhorProgresso) elMelhorProgresso.textContent = `${resumo.melhorProgresso ?? 0}%`;

                const bestCard = document.getElementById('user-best-run-card');
                const bestTitle = document.getElementById('best-run-title');
                const bestDetail = document.getElementById('best-run-detail');
                const bestTime = document.getElementById('best-run-time');
                const bestProgress = document.getElementById('best-run-progress');
                if (bestCard && resumo.melhorTempo && resumo.melhorTempo.hasPlayed) {
                    const mt = resumo.melhorTempo;
                    const min = Math.floor((mt.tempoSegundos || 0) / 60);
                    const seg = (mt.tempoSegundos || 0) % 60;
                    const tempoTxt = `${String(min).padStart(2, '0')}:${String(seg).padStart(2, '0')}`;
                    const statusMelhor = mt.zerou
                        ? '🏆 Zerou o Jogo Completo'
                        : (mt.status === 'GAME_OVER' || mt.status === 'DERROTA')
                            ? `☠️ Game Over na ${mt.faseLabel}`
                            : (mt.status === 'FASE_CONCLUIDA')
                                ? `✅ Concluiu a ${mt.faseLabel}`
                                : `💀 Morreu na ${mt.faseLabel}`;

                    bestTitle.textContent = statusMelhor;
                    bestDetail.textContent = `Parte alcançada: ${mt.parteConcluida} • Fase: ${mt.progressoFase}% | Jogo: ${mt.progressoPercentual}%`;
                    bestTime.textContent = tempoTxt;
                    bestProgress.innerHTML = renderizarBarraProgresso(mt.progressoPercentual, mt.progressoFase);
                    bestCard.style.display = 'flex';
                }
            }
        } catch (error) {
            console.error("Erro ao carregar resumo pessoal:", error);
        }
    }

    if (tbodyUserHistory && loggedUser) {
        try {
            const response = await fetch(`/api/scores/user/${encodeURIComponent(loggedUser)}`);
            const historico = await response.json();

            tbodyUserHistory.innerHTML = "";

            if (!Array.isArray(historico) || historico.length === 0) {
                tbodyUserHistory.innerHTML = `<tr><td colspan="6" style="text-align: center;">Você ainda não jogou nenhuma partida. Jogue agora!</td></tr>`;
                return;
            }

            const mapaStatus = {
                ZEROU: { texto: "🏆 ZEROU O JOGO", cor: "#4CAF50" },
                VITORIA: { texto: "🏆 ZEROU O JOGO", cor: "#4CAF50" },
                FASE_CONCLUIDA: { texto: "✅ PASSOU DE FASE", cor: "#4FC3F7" },
                MORTE: { texto: "💀 MORREU (PERDEU VIDA)", cor: "#FFA726" },
                GAME_OVER: { texto: "☠️ GAME OVER", cor: "#F44336" },
                DERROTA: { texto: "☠️ GAME OVER", cor: "#F44336" },
            };

            historico.forEach(partida => {
                const tr = document.createElement("tr");
                
                const minutos = Math.floor(partida.tempo_segundos / 60);
                const segundos = partida.tempo_segundos % 60;
                const tempoFormatado = `${String(minutos).padStart(2, '0')}:${String(segundos).padStart(2, '0')}`;
                
                const infoStatus = mapaStatus[partida.status] || { texto: escaparHtml(partida.status), cor: "#d3cbb8" };
                const parteTexto = escaparHtml(partida.parte_concluida || partida.fase || '-');
                const abates = Number(partida.inimigos_eliminados ?? 0);
                const mortes = Number(partida.mortes ?? 0);
                const dataFormatada = partida.criado_em ? new Date(partida.criado_em).toLocaleString('pt-BR') : '';

                tr.innerHTML = `
                    <td style="color: ${infoStatus.cor}; font-weight: bold;">${infoStatus.texto}</td>
                    <td>${parteTexto}</td>
                    <td class="progress-cell">${renderizarBarraProgresso(partida.progresso_percentual, partida.progresso_fase)}</td>
                    <td>${tempoFormatado}</td>
                    <td>⚔️ ${abates} / 💀 ${mortes}</td>
                    <td>${dataFormatada}</td>
                `;
                tbodyUserHistory.appendChild(tr);
            });

        } catch (error) {
            console.error("Erro ao carregar histórico pessoal:", error);
            tbodyUserHistory.innerHTML = `<tr><td colspan="6" style="text-align: center; color: #ff6b6b;">Erro ao carregar seu histórico.</td></tr>`;
        }
    }
});
