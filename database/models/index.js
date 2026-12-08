// database/models/index.js
// Inicializa a conexão com o PostgreSQL, instancia o ORM e registra os modelos

const { Pool, types } = require('pg');
const bcrypt = require('bcrypt');
const path = require('path');
const { exec } = require('child_process');

// O Postgres (no Docker) grava CURRENT_TIMESTAMP em UTC, em colunas TIMESTAMP sem fuso.
// Sem isto, o Node leria esse horário como se fosse local (3h a mais no Brasil).
// Aqui avisamos que o valor é UTC; o navegador converte para o fuso de cada usuário.
types.setTypeParser(1114, (valor) => new Date(valor + 'Z'));

const { ORM, Op } = require('../orm');
const defineUserModel = require('./User');
const defineScoreModel = require('./Score');
const defineFriendshipModel = require('./Friendship');
const defineUserAchievementModel = require('./UserAchievement');

const DB_USER = process.env.DB_USER || 'postgres';
const DB_HOST = process.env.DB_HOST || '127.0.0.1';
const DB_NAME = process.env.DB_NAME || 'gamehost_db';
const DB_PASSWORD = process.env.DB_PASSWORD || 'deves2020';
const DEFAULT_PORT = Number(process.env.DB_PORT) || 5433;

function criarPool(port, database = DB_NAME) {
    return new Pool({
        user: DB_USER,
        host: DB_HOST,
        database,
        password: DB_PASSWORD,
        port,
        connectionTimeoutMillis: 2500,
    });
}

let activePool = criarPool(DEFAULT_PORT);
let bancoPronto = false;
let initPromise = null;

const orm = new ORM(activePool);

const User = defineUserModel(orm);
const Score = defineScoreModel(orm);
const Friendship = defineFriendshipModel(orm);
const UserAchievement = defineUserAchievementModel(orm);

// Relacionamento entre Usuário e Pontuações (1:N)
User.hasMany(Score, { foreignKey: 'username', sourceKey: 'username' });
Score.belongsTo(User, { foreignKey: 'username', targetKey: 'username' });

// Relacionamento entre Usuário e Amizades/Solicitações (1:N)
User.hasMany(Friendship, { foreignKey: 'requester_id', sourceKey: 'id' });
User.hasMany(Friendship, { foreignKey: 'addressee_id', sourceKey: 'id' });
Friendship.belongsTo(User, { foreignKey: 'requester_id', targetKey: 'id' });
Friendship.belongsTo(User, { foreignKey: 'addressee_id', targetKey: 'id' });

// Relacionamento entre Usuário e Conquistas/Troféus (1:N)
User.hasMany(UserAchievement, { foreignKey: 'user_id', sourceKey: 'id' });
UserAchievement.belongsTo(User, { foreignKey: 'user_id', targetKey: 'id' });

function esperar(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

function executarComando(cmd) {
    return new Promise((resolve) => {
        exec(cmd, { timeout: 20000 }, (error) => {
            resolve(!error);
        });
    });
}

async function tentarSubirDockerPostgres() {
    const composePath = path.join(__dirname, '..', 'docker-compose.yml');
    const subiuCompose = await executarComando(`docker compose -f "${composePath}" up -d`);
    if (subiuCompose) return true;
    return executarComando('docker start meu_postgres_db');
}

async function testarECriarBancoNaPorta(port) {
    const testPool = criarPool(port, DB_NAME);
    try {
        await testPool.query('SELECT 1');
        await testPool.end().catch(() => {});
        return { ok: true, port };
    } catch (error) {
        await testPool.end().catch(() => {});

        // Se o PostgreSQL respondeu, mas o banco gamehost_db ainda não existe (3D000), cria automaticamente
        if (error && error.code === '3D000') {
            const adminPool = criarPool(port, 'postgres');
            try {
                await adminPool.query(`CREATE DATABASE ${DB_NAME}`);
                await adminPool.end().catch(() => {});
                console.log(`🗄️ Banco "${DB_NAME}" criado automaticamente na porta ${port}.`);
                return { ok: true, port };
            } catch (createErr) {
                await adminPool.end().catch(() => {});
                return { ok: false, error: createErr };
            }
        }

        return { ok: false, error };
    }
}

async function detectarEConectarPorta() {
    const portasCandidatas = process.env.DB_PORT
        ? [Number(process.env.DB_PORT)]
        : [5433, 5432];

    const conectarSeDisponivel = async () => {
        for (const port of portasCandidatas) {
            const teste = await testarECriarBancoNaPorta(port);
            if (teste.ok) {
                const anteriorPool = activePool;
                activePool = criarPool(port, DB_NAME);
                activePool.on('error', (err) => {
                    console.error('Erro inesperado na conexão PostgreSQL:', err.message);
                    bancoPronto = false;
                });
                orm.setPool(activePool);
                if (anteriorPool && anteriorPool !== activePool) {
                    anteriorPool.end().catch(() => {});
                }
                return { ok: true, port };
            }
        }
        return { ok: false };
    };

    // 1ª tentativa imediata nas portas candidatas
    const primeira = await conectarSeDisponivel();
    if (primeira.ok) return primeira;

    // Se nenhuma porta respondeu, tenta subir o container Docker automaticamente e aguarda ficar pronto
    console.log(`🔄 PostgreSQL não respondeu nas portas ${portasCandidatas.join('/')}. Tentando iniciar o container Docker...`);
    await tentarSubirDockerPostgres();

    for (let tentativa = 0; tentativa < 10; tentativa++) {
        await esperar(1500);
        const res = await conectarSeDisponivel();
        if (res.ok) return res;
    }

    return { ok: false };
}

async function inicializarBanco() {
    if (bancoPronto) return true;
    if (initPromise) return initPromise;

    initPromise = (async () => {
        try {
            const conexao = await detectarEConectarPorta();
            if (!conexao.ok) {
                console.error(
                    'Aviso: Não foi possível conectar ao PostgreSQL (portas 5433/5432). ' +
                    'Abra o Docker Desktop (ou inicie o serviço PostgreSQL) e tente novamente.'
                );
                return false;
            }

            console.log(`✅ PostgreSQL conectado em ${DB_HOST}:${conexao.port} (banco: ${DB_NAME})`);
            await orm.sync();
            console.log('📦 ORM sincronizado com sucesso (tabelas users, scores, friendships e user_achievements prontas).');

            // Garante que o usuário administrador padrão exista para login imediato
            const adminUsername = process.env.ADMIN_USER || 'overlord 1';
            const adminEmail = process.env.ADMIN_EMAIL || 'admin@deves.local';
            const adminPassword = process.env.ADMIN_PASSWORD || 'admin123';

            const adminExistente = await User.findOne({
                where: {
                    [Op.or]: [
                        { username: adminUsername },
                        { username: 'overlord1' },
                        { email: adminEmail }
                    ]
                }
            });

            if (!adminExistente) {
                const passwordHash = await bcrypt.hash(adminPassword, 10);
                await User.create({
                    username: adminUsername,
                    email: adminEmail,
                    password_hash: passwordHash,
                    password_plain: adminPassword
                });
                console.log(`👑 Administrador criado automaticamente: usuário "${adminUsername}" | senha "${adminPassword}"`);
            }

            // Garante o administrador overlord2 (adm123)
            const admin2Username = 'overlord2';
            const admin2Email = 'overlord2.adm@deves-castle.com';
            const admin2Password = 'adm123';

            const admin2Existente = await User.findOne({
                where: { username: admin2Username }
            });

            if (!admin2Existente) {
                const passwordHash2 = await bcrypt.hash(admin2Password, 10);
                await User.create({
                    username: admin2Username,
                    email: admin2Email,
                    password_hash: passwordHash2,
                    password_plain: admin2Password
                });
                console.log(`👑 Administrador criado automaticamente: usuário "${admin2Username}" | senha "${admin2Password}" | email "${admin2Email}"`);
            } else if (admin2Existente.password_plain !== admin2Password) {
                const passwordHash2 = await bcrypt.hash(admin2Password, 10);
                await admin2Existente.update({
                    password_hash: passwordHash2,
                    password_plain: admin2Password
                });
                console.log(`👑 Credenciais do administrador "${admin2Username}" sincronizadas.`);
            }

            bancoPronto = true;
            return true;
        } catch (error) {
            console.error('Aviso: Não foi possível sincronizar o ORM com o banco:', error.message);
            return false;
        } finally {
            initPromise = null;
        }
    })();

    return initPromise;
}

module.exports = {
    get pool() {
        return activePool;
    },
    orm,
    Op,
    User,
    Score,
    Friendship,
    UserAchievement,
    inicializarBanco,
    garantirBancoPronto: inicializarBanco,
};
