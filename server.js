const express = require('express');
const bcrypt = require('bcrypt');
const cors = require('cors');
const path = require('path');
const crypto = require('crypto');
const { User, Score, Friendship, Op, inicializarBanco } = require('./database/models');

const app = express();
const PORT = process.env.PORT || 3000;

// Identificador único gerado a cada inicialização do servidor.
// Se o servidor for fechado e aberto novamente, este ID muda e invalida sessões antigas.
const SERVER_BOOT_ID = crypto.randomUUID();
const SESSION_TIMEOUT_MS = 2 * 60 * 1000; // 2 minutos (120.000 ms)
const activeSessions = new Map(); // sessionToken -> { username, lastActiveAt, tabClosedAt }

// Verifica se o nome de usuário pertence ao administrador ("overlord 1" ou "overlord1")
function isUsuarioAdmin(username) {
    if (!username || typeof username !== 'string') return false;
    const normalizado = username.trim().toLowerCase();
    return normalizado === 'overlord 1' || normalizado === 'overlord1';
}

// Middlewares essenciais
app.use(express.json());
app.use(cors());

// ==========================================
// SERVE OS ARQUIVOS ESTÁTICOS ORGANIZADOS
// ==========================================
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

// ==========================================
// ROTA DE CADASTRO (REGISTER) - VIA ORM
// ==========================================
app.post('/api/register', async (req, res) => {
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
app.post('/api/login', async (req, res) => {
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
app.get('/api/admin/users', autenticarSessao, async (req, res) => {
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
app.get('/api/users/search', autenticarSessao, async (req, res) => {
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
app.post('/api/friends/request', autenticarSessao, async (req, res) => {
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
app.get('/api/notifications', autenticarSessao, async (req, res) => {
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
app.post('/api/friends/respond', autenticarSessao, async (req, res) => {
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
app.get('/api/friends', autenticarSessao, async (req, res) => {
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
app.delete('/api/friends/:friendId', autenticarSessao, async (req, res) => {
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
// ROTAS DE PONTUAÇÃO E HISTÓRICO (SCORES) - VIA ORM
// ==========================================

// Salva o resultado da partida enviado pelo Kaboom.js
app.post('/api/score', async (req, res) => {
    const { username, status, tempoSegundos } = req.body;

    if (!username || !status || tempoSegundos === undefined) {
        return res.status(400).json({ message: 'Dados incompletos para registrar o score.' });
    }

    try {
        await Score.create({
            username,
            status,
            tempo_segundos: tempoSegundos
        });
        res.status(201).json({ message: 'Pontuação registrada com sucesso!' });
    } catch (error) {
        console.error('Erro ao salvar score:', error);
        res.status(500).json({ message: 'Erro interno ao salvar pontuação.' });
    }
}); 

// Retorna as últimas 5 partidas de um usuário específico
app.get('/api/scores/user/:username', async (req, res) => {
    const { username } = req.params;

    try {
        const historico = await Score.findAll({
            attributes: ['status', 'tempo_segundos', 'criado_em'],
            where: { username },
            order: [['criado_em', 'DESC']],
            limit: 5
        });
        res.status(200).json(historico);
    } catch (error) {
        console.error('Erro ao buscar histórico do usuário:', error);
        res.status(500).json({ message: 'Erro interno ao buscar histórico pessoal.' });
    }
});

// Retorna os 10 melhores tempos (apenas vitórias, ordenados do menor para o maior tempo) para exibir no dashboard.html
app.get('/api/scores', async (req, res) => {
    try {
        const top10 = await Score.findAll({
            attributes: ['username', 'status', 'tempo_segundos', 'criado_em'],
            where: { status: 'VITORIA' },
            order: [['tempo_segundos', 'ASC'], ['criado_em', 'ASC']],
            limit: 10
        });
        res.status(200).json(top10);
    } catch (error) {
        console.error('Erro ao buscar scores:', error);
        res.status(500).json({ message: 'Erro interno ao buscar histórico.' });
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
