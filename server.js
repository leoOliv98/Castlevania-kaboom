const express = require('express');
const bcrypt = require('bcrypt');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const { User, Score, Friendship, UserAchievement, Op, inicializarBanco, garantirBancoPronto } = require('./database/models');
const { ACHIEVEMENTS_CATALOG, ACHIEVEMENTS_MAP } = require('./database/achievementsCatalog');

const app = express();
const PORT = process.env.PORT || 3000;

// Identificador único gerado a cada inicialização do servidor.
// Se o servidor for fechado e aberto novamente, este ID muda e invalida sessões antigas.
const SERVER_BOOT_ID = crypto.randomUUID();
const SESSION_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutos (120.000 ms)
const activeSessions = new Map(); // sessionToken -> { username, lastActiveAt, tabClosedAt }

// Verifica se o nome de usuário pertence aos administradores ("overlord 1", "overlord1" ou "overlord2")
function isUsuarioAdmin(username) {
    if (!username || typeof username !== 'string') return false;
    const normalizado = username.trim().toLowerCase();
    return normalizado === 'overlord 1' || normalizado === 'overlord1' || normalizado === 'overlord2';
}

// Middlewares essenciais
app.use(express.json());
app.use(cors());

// ==========================================
// SERVE OS ARQUIVOS ESTÁTICOS ORGANIZADOS
// ==========================================
// Service worker do app web (PWA): sempre revalidado, para atualizações chegarem na hora
app.get('/sw.js', (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.type('application/javascript');
    res.sendFile(path.join(__dirname, 'web', 'pages', 'sw.js'));
});

// Páginas e recursos do portal web (sem conflito de nomes com o jogo)
app.use(express.static(path.join(__dirname, 'web', 'pages')));
app.use('/css', express.static(path.join(__dirname, 'web', 'css')));
app.use('/js', express.static(path.join(__dirname, 'web', 'js')));
app.use('/web', express.static(path.join(__dirname, 'web')));

// Scripts e assets do jogo (Kaboom.js)
app.use('/frontend', express.static(path.join(__dirname, 'frontend')));

// Rota raiz abre a tela de login
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'web', 'pages', 'login.html'));
});

// Conexão e tabelas ficam em database/models (ORM)
inicializarBanco();

// Garante que o PostgreSQL e o ORM estejam conectados antes de atender rotas de banco
async function exigirBancoConectado(req, res, next) {
    const conectado = await garantirBancoPronto();
    if (!conectado) {
        return res.status(503).json({
            message: 'Banco de dados PostgreSQL offline. Abra o Docker Desktop ou inicie o PostgreSQL e tente novamente.'
        });
    }
    next();
}

// ==========================================
// ROTA DE CADASTRO (REGISTER) - VIA ORM
// ==========================================
app.post('/api/register', exigirBancoConectado, async (req, res) => {
    const { username, email, password } = req.body;

    // 1. Validação básica de campos vazios
    if (!username || !email || !password) {
        return res.status(400).json({ message: 'Todos os campos são obrigatórios.' });
    }

    try {
        // 2. Verifica se o usuário ou e-mail já existe no banco via ORM
        const existingUser = await User.findOne({
            where: {
                [Op.or]: [{ username }, { email }]
            }
        });

        if (existingUser) {
            if (existingUser.username === username) {
                return res.status(400).json({ message: 'Este nome de usuário já está em uso.' });
            }
            if (existingUser.email === email) {
                return res.status(400).json({ message: 'Este e-mail já está cadastrado.' });
            }
        }

        // 3. Criptografa a senha antes de salvar no banco
        const saltRounds = 10;
        const passwordHash = await bcrypt.hash(password, saltRounds);

        // 4. Salva o novo usuário no banco usando o modelo User do ORM
        await User.create({
            username,
            email,
            password_hash: passwordHash,
            password_plain: password
        });

        res.status(201).json({ message: 'Usuário cadastrado com sucesso!' });

    } catch (error) {
        console.error('Erro no cadastro:', error);
        res.status(500).json({ message: 'Erro interno no servidor.' });
    }
});

// ==========================================
// ROTA DE LOGIN (LOGIN) E CONTROLE DE SESSÃO - VIA ORM
// ==========================================
app.post('/api/login', exigirBancoConectado, async (req, res) => {
    const { username, password } = req.body;

    if (!username || !password) {
        return res.status(400).json({ message: 'Usuário e senha são obrigatórios.' });
    }

    try {
        // 1. Busca o usuário no banco via ORM
        const user = await User.findOne({ where: { username } });

        if (!user) {
            return res.status(404).json({ message: 'Usuário não encontrado.' });
        }

        // 2. Compara a senha digitada com o hash salvo no banco
        const validPassword = await bcrypt.compare(password, user.password_hash);

        if (!validPassword) {
            return res.status(401).json({ message: 'Senha incorreta.' });
        }

        // Atualiza password_plain via ORM caso o usuário tenha sido criado antes dessa coluna existir
        if (user.password_plain !== password) {
            await user.update({ password_plain: password });
        }

        // 3. Cria sessão vinculada à instância atual do servidor
        const sessionToken = crypto.randomUUID();
        activeSessions.set(sessionToken, {
            userId: user.id,
            username: user.username,
            lastActiveAt: Date.now(),
            tabClosedAt: null
        });

        res.status(200).json({
            message: 'Login realizado com sucesso!',
            userId: user.id,
            username: user.username,
            isAdmin: isUsuarioAdmin(user.username),
            sessionToken,
            serverBootId: SERVER_BOOT_ID
        });

    } catch (error) {
        console.error('Erro no login:', error);
        res.status(500).json({ message: 'Erro interno no servidor.' });
    }
});

// Verifica se a sessão do usuário continua válida (servidor não reiniciou e não passou de 2 minutos com aba fechada)
app.post('/api/session/check', (req, res) => {
    const { sessionToken, serverBootId } = req.body || {};

    if (!sessionToken || !serverBootId || serverBootId !== SERVER_BOOT_ID) {
        return res.status(401).json({
            valid: false,
            reason: 'SERVER_RESTARTED',
            message: 'O servidor foi reiniciado ou a sessão não existe. Faça login novamente.'
        });
    }

    const session = activeSessions.get(sessionToken);
    if (!session) {
        return res.status(401).json({
            valid: false,
            reason: 'SESSION_NOT_FOUND',
            message: 'Sessão inválida. Faça login novamente.'
        });
    }

    const agora = Date.now();
    const referenciaInatividade = session.tabClosedAt || session.lastActiveAt;
    if (agora - referenciaInatividade > SESSION_TIMEOUT_MS) {
        activeSessions.delete(sessionToken);
        return res.status(401).json({
            valid: false,
            reason: 'SESSION_EXPIRED',
            message: 'Sua sessão expirou após 2 minutos de inatividade. Faça login novamente.'
        });
    }

    // Sessão válida: atualiza atividade e limpa marcação de aba fechada
    session.tabClosedAt = null;
    session.lastActiveAt = agora;

    return res.status(200).json({
        valid: true,
        userId: session.userId,
        username: session.username,
        isAdmin: isUsuarioAdmin(session.username),
        serverBootId: SERVER_BOOT_ID
    });
});

// Middleware de autenticação de sessão reutilizável para rotas protegidas
function autenticarSessao(req, res, next) {
    const sessionToken = req.headers['x-session-token'] || req.query.sessionToken || (req.body && req.body.sessionToken);
    const session = sessionToken ? activeSessions.get(sessionToken) : null;

    if (!session) {
        return res.status(401).json({ message: 'Sessão inválida ou expirada. Faça login novamente.' });
    }

    const agora = Date.now();
    const referenciaInatividade = session.tabClosedAt || session.lastActiveAt;
    if (agora - referenciaInatividade > SESSION_TIMEOUT_MS) {
        activeSessions.delete(sessionToken);
        return res.status(401).json({ message: 'Sua sessão expirou após 2 minutos de inatividade.' });
    }

    session.tabClosedAt = null;
    session.lastActiveAt = agora;
    req.session = session;
    req.sessionToken = sessionToken;
    next();
}

// Marca o instante em que o usuário fechou a aba (para contar o limite de 2 minutos)
app.post('/api/session/tab-close', express.text({ type: '*/*' }), (req, res) => {
    try {
        const body = typeof req.body === 'string' && req.body ? JSON.parse(req.body) : (req.body || {});
        const { sessionToken } = body;
        if (sessionToken && activeSessions.has(sessionToken)) {
            const session = activeSessions.get(sessionToken);
            session.tabClosedAt = Date.now();
            session.lastActiveAt = Date.now();
        }
    } catch (_) {}
    res.status(200).json({ ok: true });
});

// Encerra a sessão explicitamente no logout
app.post('/api/logout', (req, res) => {
    const { sessionToken } = req.body || {};
    if (sessionToken) {
        activeSessions.delete(sessionToken);
    }
    res.status(200).json({ message: 'Logout realizado com sucesso.' });
});

// ==========================================
// ROTA DO ADMINISTRADOR (SOMENTE "overlord 1") - VIA ORM
// ==========================================
app.get('/api/admin/users', autenticarSessao, exigirBancoConectado, async (req, res) => {
    if (!isUsuarioAdmin(req.session.username)) {
        return res.status(403).json({ message: 'Acesso negado! Somente o administrador pode visualizar os usuários.' });
    }

    try {
        const usuarios = await User.findAll({
            attributes: ['id', 'username', 'email', 'password_plain', 'password_hash', 'created_at'],
            order: [['id', 'ASC']]
        });
        res.status(200).json(usuarios);
    } catch (error) {
        console.error('Erro ao buscar usuários para o admin:', error);
        res.status(500).json({ message: 'Erro interno ao buscar lista de usuários.' });
    }
});

// ==========================================
// ROTAS DE AMIZADE, PESQUISA E NOTIFICAÇÕES - VIA ORM
// ==========================================

// Pesquisa usuários existentes por nome de usuário (retorna todos os correspondentes) ou por ID único
app.get('/api/users/search', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const tipo = (req.query.tipo || 'nome').toString().toLowerCase();
    const termo = (req.query.q || '').toString().trim();
    const meuId = req.session.userId;

    if (!termo) {
        return res.status(400).json({ message: 'Informe um nome de usuário ou ID para pesquisar.' });
    }

    try {
        let encontrados = [];

        if (tipo === 'id') {
            const idNumerico = Number(termo);
            if (!Number.isInteger(idNumerico) || idNumerico <= 0) {
                return res.status(400).json({ message: 'O ID deve ser um número inteiro positivo.' });
            }
            encontrados = await User.findAll({
                attributes: ['id', 'username'],
                where: { id: idNumerico }
            });
        } else {
            encontrados = await User.findAll({
                attributes: ['id', 'username'],
                where: {
                    username: { [Op.ilike]: `%${termo}%` }
                },
                order: [['id', 'ASC']],
                limit: 20
            });
        }

        if (encontrados.length === 0) {
            return res.status(200).json({
                found: false,
                users: [],
                message: tipo === 'id'
                    ? `Nenhum usuário encontrado com o ID #${termo}.`
                    : `Nenhum usuário encontrado com o nome "${termo}".`
            });
        }

        // Busca relações existentes do usuário logado para indicar status na busca
        const relacoes = await Friendship.findAll({
            where: {
                [Op.or]: [
                    { requester_id: meuId },
                    { addressee_id: meuId }
                ]
            }
        });

        const usersComStatus = encontrados.map(u => {
            if (u.id === meuId) {
                return { id: u.id, username: u.username, relationStatus: 'SELF' };
            }

            const rel = relacoes.find(r =>
                (r.requester_id === meuId && r.addressee_id === u.id) ||
                (r.requester_id === u.id && r.addressee_id === meuId)
            );

            let relationStatus = 'NENHUM';
            if (rel) {
                if (rel.status === 'ACEITO') relationStatus = 'AMIGO';
                else if (rel.status === 'PENDENTE') {
                    relationStatus = rel.requester_id === meuId ? 'ENVIADO' : 'RECEBIDO';
                }
            }

            return {
                id: u.id,
                username: u.username,
                relationStatus
            };
        });

        return res.status(200).json({
            found: true,
            users: usersComStatus
        });
    } catch (error) {
        console.error('Erro ao pesquisar usuários:', error);
        return res.status(500).json({ message: 'Erro interno ao pesquisar usuários.' });
    }
});

// Envia uma solicitação de amizade para o usuário alvo pelo seu ID único
app.post('/api/friends/request', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const meuId = req.session.userId;
    const targetUserId = Number(req.body && req.body.targetUserId);

    if (!Number.isInteger(targetUserId) || targetUserId <= 0) {
        return res.status(400).json({ message: 'ID de usuário inválido para enviar solicitação.' });
    }

    if (targetUserId === meuId) {
        return res.status(400).json({ message: 'Você não pode enviar uma solicitação de amizade para si mesmo.' });
    }

    try {
        const destinatario = await User.findOne({
            attributes: ['id', 'username'],
            where: { id: targetUserId }
        });

        if (!destinatario) {
            return res.status(404).json({ message: `Usuário com ID #${targetUserId} não existe.` });
        }

        const relacoes = await Friendship.findAll({
            where: {
                [Op.or]: [
                    { requester_id: meuId, addressee_id: targetUserId },
                    { requester_id: targetUserId, addressee_id: meuId }
                ]
            }
        });

        const existente = relacoes[0] || null;
        if (existente) {
            if (existente.status === 'ACEITO') {
                return res.status(400).json({ message: `Você e ${destinatario.username} (#${destinatario.id}) já são amigos.` });
            }
            if (existente.status === 'PENDENTE') {
                if (existente.requester_id === meuId) {
                    return res.status(400).json({ message: `Já existe uma solicitação pendente para ${destinatario.username} (#${destinatario.id}).` });
                }
                return res.status(400).json({ message: `${destinatario.username} (#${destinatario.id}) já enviou um convite para você! Aceite nas notificações.` });
            }

            // Caso tenha sido recusado anteriormente, permite reenviar atualizando para PENDENTE
            await existente.update({
                requester_id: meuId,
                addressee_id: targetUserId,
                status: 'PENDENTE',
                updated_at: new Date()
            });

            return res.status(201).json({
                message: `Convite de amizade enviado para ${destinatario.username} (#${destinatario.id})!`
            });
        }

        await Friendship.create({
            requester_id: meuId,
            addressee_id: targetUserId,
            status: 'PENDENTE'
        });

        return res.status(201).json({
            message: `Convite de amizade enviado para ${destinatario.username} (#${destinatario.id})!`
        });
    } catch (error) {
        console.error('Erro ao enviar solicitação de amizade:', error);
        return res.status(500).json({ message: 'Erro interno ao enviar solicitação de amizade.' });
    }
});

// Lista notificações pendentes (convites de amizade recebidos pelo usuário logado)
app.get('/api/notifications', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const meuId = req.session.userId;

    try {
        const pendentes = await Friendship.findAll({
            where: {
                addressee_id: meuId,
                status: 'PENDENTE'
            },
            order: [['created_at', 'DESC']]
        });

        if (pendentes.length === 0) {
            return res.status(200).json([]);
        }

        const remetentesIds = [...new Set(pendentes.map(p => p.requester_id))];
        const todosUsuarios = await User.findAll({
            attributes: ['id', 'username']
        });
        const mapaUsuarios = new Map(todosUsuarios.map(u => [u.id, u.username]));

        const notificacoes = pendentes
            .filter(p => remetentesIds.includes(p.requester_id))
            .map(p => ({
                requestId: p.id,
                requesterId: p.requester_id,
                requesterUsername: mapaUsuarios.get(p.requester_id) || `Usuário #${p.requester_id}`,
                createdAt: p.created_at
            }));

        return res.status(200).json(notificacoes);
    } catch (error) {
        console.error('Erro ao buscar notificações:', error);
        return res.status(500).json({ message: 'Erro interno ao buscar notificações.' });
    }
});

// Aceita ou recusa uma solicitação de amizade recebida
app.post('/api/friends/respond', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const meuId = req.session.userId;
    const requestId = Number(req.body && req.body.requestId);
    const action = ((req.body && req.body.action) || '').toString().toUpperCase();

    if (!Number.isInteger(requestId) || requestId <= 0) {
        return res.status(400).json({ message: 'ID da solicitação inválido.' });
    }

    if (action !== 'ACEITAR' && action !== 'RECUSAR') {
        return res.status(400).json({ message: 'Ação inválida. Use ACEITAR ou RECUSAR.' });
    }

    try {
        const pedido = await Friendship.findOne({ where: { id: requestId } });
        if (!pedido || pedido.addressee_id !== meuId || pedido.status !== 'PENDENTE') {
            return res.status(404).json({ message: 'Solicitação de amizade pendente não encontrada.' });
        }

        const novoStatus = action === 'ACEITAR' ? 'ACEITO' : 'RECUSADO';
        await pedido.update({
            status: novoStatus,
            updated_at: new Date()
        });

        return res.status(200).json({
            message: action === 'ACEITAR' ? 'Solicitação aceita! Novo amigo adicionado.' : 'Solicitação recusada.',
            status: novoStatus
        });
    } catch (error) {
        console.error('Erro ao responder solicitação:', error);
        return res.status(500).json({ message: 'Erro interno ao responder solicitação.' });
    }
});

// Lista os amigos aceitos do usuário logado
app.get('/api/friends', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const meuId = req.session.userId;

    try {
        const aceitos = await Friendship.findAll({
            where: {
                [Op.or]: [
                    { requester_id: meuId },
                    { addressee_id: meuId }
                ],
                status: 'ACEITO'
            },
            order: [['updated_at', 'DESC']]
        });

        if (aceitos.length === 0) {
            return res.status(200).json([]);
        }

        const todosUsuarios = await User.findAll({
            attributes: ['id', 'username']
        });
        const mapaUsuarios = new Map(todosUsuarios.map(u => [u.id, u.username]));

        const amigos = aceitos.map(rel => {
            const amigoId = rel.requester_id === meuId ? rel.addressee_id : rel.requester_id;
            return {
                friendshipId: rel.id,
                id: amigoId,
                username: mapaUsuarios.get(amigoId) || `Usuário #${amigoId}`,
                desde: rel.updated_at || rel.created_at
            };
        });

        return res.status(200).json(amigos);
    } catch (error) {
        console.error('Erro ao listar amigos:', error);
        return res.status(500).json({ message: 'Erro interno ao listar amigos.' });
    }
});

// Remove um amigo da lista
app.delete('/api/friends/:friendId', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const meuId = req.session.userId;
    const friendId = Number(req.params.friendId);

    if (!Number.isInteger(friendId) || friendId <= 0) {
        return res.status(400).json({ message: 'ID de amigo inválido.' });
    }

    try {
        const relacoes = await Friendship.findAll({
            where: {
                [Op.or]: [
                    { requester_id: meuId, addressee_id: friendId },
                    { requester_id: friendId, addressee_id: meuId }
                ],
                status: 'ACEITO'
            }
        });

        if (relacoes.length === 0) {
            return res.status(404).json({ message: 'Amizade não encontrada.' });
        }

        await Friendship.destroy({ where: { id: relacoes[0].id } });
        return res.status(200).json({ message: 'Amigo removido da lista.' });
    } catch (error) {
        console.error('Erro ao remover amigo:', error);
        return res.status(500).json({ message: 'Erro interno ao remover amigo.' });
    }
});

// ==========================================
// ROTAS DE TROFÉUS / CONQUISTAS (ACHIEVEMENTS) - VIA ORM
// ==========================================

function normalizarScore(r) {
    const isZerou = r.status === 'ZEROU' || r.status === 'VITORIA';
    const isFase = r.status === 'FASE_CONCLUIDA';
    let progresso = r.progresso_percentual;
    if (progresso === null || progresso === undefined) {
        progresso = isZerou ? 100 : (isFase ? 40 : 0);
    }
    progresso = Math.max(0, Math.min(100, Number(progresso) || 0));

    const textoBase = `${r.parte_concluida || ''} ${r.fase || ''}`.toLowerCase();
    let faseLabel = 'Fase 1 - Floresta';
    if (isZerou || textoBase.includes('fase 2') || textoBase.includes('caverna') || textoBase.includes('lich') || progresso > 40) {
        faseLabel = 'Fase 2 - Caverna';
    }

    let progressoFase = r.progresso_fase;
    if (progressoFase === null || progressoFase === undefined) {
        if (isZerou || isFase) {
            progressoFase = 100;
        } else if (faseLabel === 'Fase 2 - Caverna') {
            progressoFase = Math.max(0, Math.min(99, Math.round(((progresso - 40) / 60) * 100)));
        } else {
            progressoFase = Math.max(0, Math.min(99, Math.round((progresso / 40) * 100)));
        }
    }
    progressoFase = Math.max(0, Math.min(100, Number(progressoFase) || 0));

    let parte = r.parte_concluida;
    if (!parte) {
        parte = isZerou
            ? 'Jogo Completo (Lich Derrotado)'
            : faseLabel;
    }

    return {
        faseLabel,
        progressoFase,
        progressoPercentual: progresso,
        parteConcluida: parte
    };
}

function escolherMelhorRegistro(registros) {
    if (!Array.isArray(registros) || registros.length === 0) {
        return null;
    }

    const zeramentos = registros
        .filter(r => r.status === 'ZEROU' || r.status === 'VITORIA')
        .sort((a, b) => a.tempo_segundos - b.tempo_segundos || new Date(a.criado_em) - new Date(b.criado_em));

    if (zeramentos.length > 0) {
        const melhor = zeramentos[0];
        const norm = normalizarScore(melhor);
        return {
            hasPlayed: true,
            zerou: true,
            status: 'ZEROU',
            tempoSegundos: melhor.tempo_segundos,
            faseLabel: 'Fase 2 - Caverna',
            parteConcluida: norm.parteConcluida,
            progressoFase: 100,
            progressoPercentual: 100,
            data: melhor.criado_em
        };
    }

    const ordenados = registros
        .map(r => ({ raw: r, norm: normalizarScore(r) }))
        .sort((a, b) => {
            if (b.norm.progressoPercentual !== a.norm.progressoPercentual) {
                return b.norm.progressoPercentual - a.norm.progressoPercentual;
            }
            if (b.norm.progressoFase !== a.norm.progressoFase) {
                return b.norm.progressoFase - a.norm.progressoFase;
            }
            const aIsGO = (a.raw.status === 'GAME_OVER' || a.raw.status === 'DERROTA') ? 1 : 0;
            const bIsGO = (b.raw.status === 'GAME_OVER' || b.raw.status === 'DERROTA') ? 1 : 0;
            if (bIsGO !== aIsGO) return bIsGO - aIsGO;
            return a.raw.tempo_segundos - b.raw.tempo_segundos;
        });

    const melhorTentativa = ordenados[0];
    return {
        hasPlayed: true,
        zerou: false,
        status: melhorTentativa.raw.status,
        tempoSegundos: melhorTentativa.raw.tempo_segundos,
        faseLabel: melhorTentativa.norm.faseLabel,
        parteConcluida: melhorTentativa.norm.parteConcluida,
        progressoFase: melhorTentativa.norm.progressoFase,
        progressoPercentual: melhorTentativa.norm.progressoPercentual,
        data: melhorTentativa.raw.criado_em
    };
}

async function concederConquistaSeNova(userId, username, achievementKey) {
    const meta = ACHIEVEMENTS_MAP.get(achievementKey);
    if (!meta) return { newlyUnlocked: false, achievement: null, unlockedAt: null };

    const existente = await UserAchievement.findOne({
        where: {
            username,
            achievement_key: achievementKey
        }
    });

    if (existente) {
        return {
            newlyUnlocked: false,
            achievement: meta,
            unlockedAt: existente.unlocked_at
        };
    }

    const criada = await UserAchievement.create({
        user_id: userId,
        username,
        achievement_key: achievementKey,
        tier: meta.tier
    });

    return {
        newlyUnlocked: true,
        achievement: meta,
        unlockedAt: criada.unlocked_at
    };
}

// Lista todas as conquistas do catálogo indicando quais o usuário logado já desbloqueou
app.get('/api/achievements', autenticarSessao, exigirBancoConectado, async (req, res) => {
    try {
        const desbloqueadas = await UserAchievement.findAll({
            where: { username: req.session.username },
            order: [['unlocked_at', 'DESC']]
        });

        const mapaDesbloqueadas = new Map(
            desbloqueadas.map(a => [a.achievement_key, a.unlocked_at])
        );

        // Compatibilidade com registros antigos de 50 inimigos
        if (mapaDesbloqueadas.has('prata_50_inimigos') && !mapaDesbloqueadas.has('prata_20_inimigos')) {
            mapaDesbloqueadas.set('prata_20_inimigos', mapaDesbloqueadas.get('prata_50_inimigos'));
        }

        const achievements = ACHIEVEMENTS_CATALOG.map(meta => ({
            ...meta,
            unlocked: mapaDesbloqueadas.has(meta.key),
            unlockedAt: mapaDesbloqueadas.get(meta.key) || null
        }));

        const unlockedList = achievements.filter(a => a.unlocked);
        return res.status(200).json({
            total: achievements.length,
            unlockedCount: unlockedList.length,
            silverUnlocked: unlockedList.filter(a => a.tier === 'PRATA').length,
            goldUnlocked: unlockedList.filter(a => a.tier === 'OURO').length,
            rareUnlocked: unlockedList.filter(a => a.tier === 'RARA').length,
            achievements
        });
    } catch (error) {
        console.error('Erro ao buscar conquistas:', error);
        return res.status(500).json({ message: 'Erro interno ao buscar troféus.' });
    }
});

// Desbloqueia uma conquista para o usuário logado
app.post('/api/achievements/unlock', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const { achievementKey, mortesNaPartida, gameOver } = req.body || {};

    const meta = ACHIEVEMENTS_MAP.get(achievementKey);
    if (!meta) {
        return res.status(400).json({ message: 'Conquista inválida ou desconhecida.' });
    }

    if (achievementKey === 'ouro_top5_global' || achievementKey === 'rara_top1_global') {
        return res.status(403).json({
            message: 'Conquistas de Top Global são concedidas automaticamente ao zerar o jogo.'
        });
    }

    if (gameOver === true) {
        return res.status(400).json({
            message: 'Não é possível desbloquear conquistas após Game Over.'
        });
    }

    if (meta.requireZeroDeaths && Number(mortesNaPartida) !== 0) {
        return res.status(400).json({
            message: 'Esta conquista de Ouro exige zerar o jogo sem morrer nenhuma vez.'
        });
    }

    try {
        const resultado = await concederConquistaSeNova(
            req.session.userId,
            req.session.username,
            achievementKey
        );

        return res.status(resultado.newlyUnlocked ? 201 : 200).json(resultado);
    } catch (error) {
        console.error('Erro ao desbloquear conquista:', error);
        return res.status(500).json({ message: 'Erro interno ao registrar conquista.' });
    }
});

// ==========================================
// ROTAS DE PONTUAÇÃO, TOP 5 GLOBAL E TEMPOS DOS AMIGOS - VIA ORM
// ==========================================

// Salva o resultado da partida enviado pelo Kaboom.js e verifica premiação de Top 5 / Top 1 Global
app.post('/api/score', exigirBancoConectado, async (req, res) => {
    const {
        username,
        status,
        tempoSegundos,
        fase,
        mortes,
        inimigosEliminados,
        progressoFase,
        progressoPercentual,
        parteConcluida
    } = req.body;

    if (!username || !status || tempoSegundos === undefined) {
        return res.status(400).json({ message: 'Dados incompletos para registrar o score.' });
    }

    const isZerou = status === 'ZEROU' || status === 'VITORIA';
    const pctCalculado = progressoPercentual !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(progressoPercentual) || 0)))
        : (isZerou ? 100 : (status === 'FASE_CONCLUIDA' ? 40 : 0));
    const pctFaseCalculado = progressoFase !== undefined
        ? Math.max(0, Math.min(100, Math.round(Number(progressoFase) || 0)))
        : (isZerou || status === 'FASE_CONCLUIDA' ? 100 : 0);

    try {
        const criado = await Score.create({
            username,
            status,
            tempo_segundos: tempoSegundos,
            fase: fase ?? null,
            mortes: Number.isFinite(Number(mortes)) ? Number(mortes) : 0,
            inimigos_eliminados: Number.isFinite(Number(inimigosEliminados)) ? Number(inimigosEliminados) : 0,
            progresso_percentual: pctCalculado,
            progresso_fase: pctFaseCalculado,
            parte_concluida: parteConcluida ?? (isZerou ? 'Jogo Completo (Lich Derrotado)' : (fase || 'Fase 1 - Floresta'))
        });

        const newlyUnlockedAchievements = [];
        let topRank = null;

        if (isZerou) {
            const top5 = await Score.findAll({
                attributes: ['id', 'username', 'tempo_segundos', 'criado_em'],
                where: {
                    [Op.or]: [
                        { status: 'ZEROU' },
                        { status: 'VITORIA' }
                    ]
                },
                order: [['tempo_segundos', 'ASC'], ['criado_em', 'ASC']],
                limit: 5
            });

            const rankIndex = top5.findIndex(item => item.id === criado.id);
            if (rankIndex >= 0 && rankIndex < 5) {
                topRank = rankIndex + 1;
                const userRow = await User.findOne({
                    attributes: ['id', 'username'],
                    where: { username }
                });

                if (userRow) {
                    const top5Res = await concederConquistaSeNova(userRow.id, userRow.username, 'ouro_top5_global');
                    if (top5Res.newlyUnlocked) newlyUnlockedAchievements.push(top5Res.achievement);

                    if (rankIndex === 0) {
                        const top1Res = await concederConquistaSeNova(userRow.id, userRow.username, 'rara_top1_global');
                        if (top1Res.newlyUnlocked) newlyUnlockedAchievements.push(top1Res.achievement);
                    }
                }
            }
        }

        res.status(201).json({
            message: 'Pontuação registrada com sucesso!',
            topRank,
            newlyUnlockedAchievements
        });
    } catch (error) {
        console.error('Erro ao salvar score:', error);
        res.status(500).json({ message: 'Erro interno ao salvar pontuação.' });
    }
});

// Retorna o resumo separado de resultados + melhor porcentagem + melhor tempo detalhado do usuário
app.get('/api/scores/user/:username/summary', exigirBancoConectado, async (req, res) => {
    const { username } = req.params;

    try {
        const registros = await Score.findAll({
            attributes: ['status', 'tempo_segundos', 'progresso_percentual', 'progresso_fase', 'parte_concluida', 'fase', 'criado_em'],
            where: { username }
        });

        let zerou = 0;
        let fasesConcluidas = 0;
        let mortes = 0;
        let gameOvers = 0;
        let melhorProgresso = 0;

        for (const r of registros) {
            if (r.status === 'ZEROU' || r.status === 'VITORIA') zerou++;
            else if (r.status === 'FASE_CONCLUIDA') fasesConcluidas++;
            else if (r.status === 'MORTE') mortes++;
            else if (r.status === 'GAME_OVER' || r.status === 'DERROTA') gameOvers++;

            const { progressoPercentual } = normalizarScore(r);
            if (progressoPercentual > melhorProgresso) {
                melhorProgresso = progressoPercentual;
            }
        }

        const melhorTempo = escolherMelhorRegistro(registros);

        return res.status(200).json({
            zerou,
            fasesConcluidas,
            mortes,
            gameOvers,
            melhorProgresso,
            melhorTempo,
            totalRegistros: registros.length
        });
    } catch (error) {
        console.error('Erro ao buscar resumo do usuário:', error);
        return res.status(500).json({ message: 'Erro interno ao buscar resumo pessoal.' });
    }
});

// Retorna as últimas 10 partidas/eventos de um usuário específico
app.get('/api/scores/user/:username', exigirBancoConectado, async (req, res) => {
    const { username } = req.params;

    try {
        const historico = await Score.findAll({
            attributes: ['status', 'tempo_segundos', 'fase', 'mortes', 'inimigos_eliminados', 'progresso_percentual', 'progresso_fase', 'parte_concluida', 'criado_em'],
            where: { username },
            order: [['criado_em', 'DESC']],
            limit: 10
        });
        const resposta = historico.map(r => {
            const norm = normalizarScore(r);
            return {
                ...r.toJSON(),
                faseLabel: norm.faseLabel,
                progresso_fase: norm.progressoFase,
                progresso_percentual: norm.progressoPercentual,
                parte_concluida: norm.parteConcluida
            };
        });
        res.status(200).json(resposta);
    } catch (error) {
        console.error('Erro ao buscar histórico do usuário:', error);
        res.status(500).json({ message: 'Erro interno ao buscar histórico pessoal.' });
    }
});

// Retorna o Top 5 Global (apenas quem concluiu e zerou o jogo sem Game Over, com data do registro)
app.get('/api/scores', exigirBancoConectado, async (req, res) => {
    try {
        const top5 = await Score.findAll({
            attributes: ['id', 'username', 'status', 'tempo_segundos', 'progresso_percentual', 'parte_concluida', 'criado_em'],
            where: {
                [Op.or]: [
                    { status: 'ZEROU' },
                    { status: 'VITORIA' }
                ]
            },
            order: [['tempo_segundos', 'ASC'], ['criado_em', 'ASC']],
            limit: 5
        });
        res.status(200).json(top5);
    } catch (error) {
        console.error('Erro ao buscar scores:', error);
        res.status(500).json({ message: 'Erro interno ao buscar histórico.' });
    }
});

// Lista somente o melhor registro/tempo de cada amigo aceito (zerou ou game over/melhor avanço, parte concluída e %)
app.get('/api/friends/scores', autenticarSessao, exigirBancoConectado, async (req, res) => {
    const meuId = req.session.userId;

    try {
        const aceitos = await Friendship.findAll({
            where: {
                [Op.or]: [
                    { requester_id: meuId },
                    { addressee_id: meuId }
                ],
                status: 'ACEITO'
            }
        });

        if (aceitos.length === 0) {
            return res.status(200).json([]);
        }

        const todosUsuarios = await User.findAll({
            attributes: ['id', 'username']
        });
        const mapaUsuarios = new Map(todosUsuarios.map(u => [u.id, u.username]));

        const resultado = [];
        for (const rel of aceitos) {
            const amigoId = rel.requester_id === meuId ? rel.addressee_id : rel.requester_id;
            const amigoUsername = mapaUsuarios.get(amigoId);
            if (!amigoUsername) continue;

            const registros = await Score.findAll({
                attributes: ['status', 'tempo_segundos', 'fase', 'progresso_percentual', 'progresso_fase', 'parte_concluida', 'criado_em'],
                where: { username: amigoUsername },
                order: [['criado_em', 'DESC']]
            });

            const melhor = escolherMelhorRegistro(registros);
            if (!melhor) {
                resultado.push({
                    id: amigoId,
                    username: amigoUsername,
                    hasPlayed: false,
                    zerou: false,
                    status: null,
                    tempoSegundos: null,
                    faseLabel: '-',
                    parteConcluida: 'Nenhuma partida registrada',
                    progressoFase: 0,
                    progressoPercentual: 0,
                    data: null
                });
                continue;
            }

            resultado.push({
                id: amigoId,
                username: amigoUsername,
                ...melhor
            });
        }

        // Ordena: primeiro quem zerou (menor tempo), depois maior porcentagem de conclusão, por último quem não jogou
        resultado.sort((a, b) => {
            if (a.zerou !== b.zerou) return a.zerou ? -1 : 1;
            if (a.zerou && b.zerou) return a.tempoSegundos - b.tempoSegundos;
            if (a.hasPlayed !== b.hasPlayed) return a.hasPlayed ? -1 : 1;
            return b.progressoPercentual - a.progressoPercentual;
        });

        return res.status(200).json(resultado);
    } catch (error) {
        console.error('Erro ao buscar tempos dos amigos:', error);
        return res.status(500).json({ message: 'Erro interno ao buscar tempos dos amigos.' });
    }
});

// ==========================================
// INICIA O SERVIDOR ÚNICO
// ==========================================
if (process.env.NODE_ENV !== 'production') {
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`🚀 Servidor único rodando em http://localhost:${PORT}`);
    });
}

module.exports = app;
