# Relatório Técnico do Projeto — DEVES: O Despertar do Mago

## 1. Visão Geral do Sistema
**DEVES: O Despertar do Mago** é uma aplicação web Full-Stack que integra um portal de gerenciamento de jogadores, sessões, amizades, conquistas e rankings (Speedruns) a um jogo 2D de ação e plataforma em estilo *Dark Fantasy* construído com **Kaboom.js**.

O sistema é servido de forma unificada por uma aplicação **Node.js / Express**, responsável tanto pela entrega dos recursos estáticos (portal web e assets do jogo) quanto pelo fornecimento de uma **API RESTful** integrada ao banco de dados relacional **PostgreSQL** por meio de uma camada **ORM (Object-Relational Mapping)**.

---

## 2. Arquitetura e Stack Tecnológica

### 2.1. Linguagens e Ambientes
- **JavaScript (ES6+):** Linguagem principal utilizada em todas as camadas (Backend CommonJS e Frontend ES Modules).
- **HTML5 & CSS3:** Estruturação semântica e estilização temática (*Cinzel* e *Crimson Text*) das páginas do portal.
- **SQL (PostgreSQL 15):** Persistência relacional executada em container Docker (`database/docker-compose.yml`), exposta na porta **5433** do computador (mapeada para a 5432 do container).
- **Tiled Editor (`.tmj`):** Os mapas das duas fases são desenhados manualmente no Tiled e interpretados pelo jogo em tempo de execução.
- **PWA (Progressive Web App):** Manifesto, *service worker* e ícones permitem instalar o portal e o jogo como aplicativo, com janela e ícone próprios (seção 8).

### 2.2. Diagrama de Arquitetura
```mermaid
flowchart TD
    subgraph Cliente ["Navegador (Cliente)"]
        Portal["Portal Web (login, register, dashboard)"]
        AuthJS["Monitor de Sessão, Amigos, Notificações e Troféus (portal-auth.js)"]
        Game["Motor de Jogo Kaboom.js (play.html / game.js)"]
        PWA["App Web instalável (manifest, sw.js e pwa.js)"]
    end

    subgraph Servidor ["Backend Node.js (server.js)"]
        Express["API RESTful Express 5"]
        SessionMgr["Gerenciador de Sessões em Memória (SERVER_BOOT_ID + Timeout 2m)"]
        Catalogo["Catálogo de Conquistas (database/achievementsCatalog.js)"]
        ORM["Camada ORM (database/orm.js)"]
        Models["Modelos User, Score, Friendship e UserAchievement (database/models/)"]
    end

    subgraph Banco ["Infraestrutura de Dados"]
        PG[("PostgreSQL 15 (gamehost_db)")]
    end

    Portal --> AuthJS
    Portal --> PWA
    PWA -- "GET /sw.js, /manifest.webmanifest (cache de imagens e sons)" --> Express
    Game --> AuthJS
    Game -- "POST /api/score" --> Express
    Game -- "POST /api/achievements/unlock" --> Express
    AuthJS -- "REST JSON (Login, Check, Ranking, Amigos, Troféus, Admin)" --> Express
    Express --> SessionMgr
    Express --> Catalogo
    Express --> Models
    Models --> ORM
    ORM -- "SQL Parametrizado (pg Pool)" --> PG
```

---

## 3. Camada ORM e Modelagem de Dados

### 3.1. Implementação do ORM ([`database/orm.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/database/orm.js))
Para abstrair o acesso ao banco de dados e eliminar consultas SQL manuais espalhadas pelas rotas HTTP, foi implementada uma camada ORM sobre o pacote `pg`:
- **Sincronização de Esquema (`orm.sync()`):** Inspeciona os atributos de cada modelo e executa automaticamente `CREATE TABLE IF NOT EXISTS` e `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` ao iniciar o servidor. Por isso as tabelas e colunas novas (amizades, conquistas e campos de progresso) são criadas sem scripts SQL manuais.
- **Prevenção contra SQL Injection:** Todas as cláusulas `WHERE`, `INSERT` e `UPDATE` utilizam *placeholders* posicionais parametrizados (`$1, $2, ...`).
- **Operadores e Métodos de Consulta:** Suporte a `Model.create()`, `Model.findOne()`, `Model.findAll({ where, attributes, order, limit })`, `Model.update()`, `Model.destroy()` e operadores compostos como `Op.or`.
- **Relacionamentos:** `User.hasMany(Score)`, `Score.belongsTo(User)` e relações entre `User` e `Friendship` (como solicitante e como destinatário), definidos em `database/models/index.js`.
- **Conexão:** Parâmetros lidos de variáveis de ambiente (`DB_USER`, `DB_HOST`, `DB_NAME`, `DB_PASSWORD`, `DB_PORT`), com valores padrão para o ambiente local (porta `5433`). Timestamps `TIMESTAMP` gravados em UTC pelo Postgres são interpretados como UTC pelo Node, e o navegador converte para o fuso de cada usuário.

### 3.2. Modelos Relacionais ([`database/models/`](file:///d:/Projeto%20Game/Castlevania-kaboom/database/models/index.js))
1. **Modelo `User` ([`database/models/User.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/database/models/User.js)) — Tabela `users`**:
   - `id` (`SERIAL PRIMARY KEY`) — também é o **ID único** usado para pesquisar e adicionar amigos.
   - `username` (`VARCHAR(50) UNIQUE NOT NULL`)
   - `email` (`VARCHAR(100) UNIQUE NOT NULL`)
   - `password_hash` (`VARCHAR(255) NOT NULL`) — Hash gerado com `bcrypt` (10 *salt rounds*).
   - `password_plain` (`VARCHAR(255)`) — Armazenado para auditoria exclusiva pelo administrador no painel restrito.
   - `created_at` (`TIMESTAMP DEFAULT CURRENT_TIMESTAMP`)
2. **Modelo `Score` ([`database/models/Score.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/database/models/Score.js)) — Tabela `scores`**: registra cada evento relevante de uma partida.
   - `id` (`SERIAL PRIMARY KEY`)
   - `username` (`VARCHAR(50) NOT NULL`) — Relacionamento `1:N` com `User`.
   - `status` (`VARCHAR(20) NOT NULL`) — `ZEROU` (jogo completo), `FASE_CONCLUIDA`, `MORTE` (perdeu uma vida e continuou) ou `GAME_OVER`. Os valores antigos `VITORIA` e `DERROTA` continuam sendo reconhecidos.
   - `tempo_segundos` (`INTEGER NOT NULL`) — Tempo decorrido na partida em segundos.
   - `fase` (`VARCHAR(50)`) — Rótulo da fase (ex.: `Fase 1 - Floresta`).
   - `mortes` (`INTEGER`) e `inimigos_eliminados` (`INTEGER`) — Estatísticas da partida.
   - `progresso_percentual` (`INTEGER`) — Avanço no jogo inteiro (0 a 100).
   - `progresso_fase` (`INTEGER`) — Avanço dentro da fase atual (0 a 100).
   - `parte_concluida` (`VARCHAR(100)`) — Texto descritivo de onde o jogador parou ou concluiu (ex.: `Fase 1 - Floresta (Boss Guardião - 2ª Fase)`).
   - `criado_em` (`TIMESTAMP DEFAULT CURRENT_TIMESTAMP`)
3. **Modelo `Friendship` ([`database/models/Friendship.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/database/models/Friendship.js)) — Tabela `friendships`**: solicitações e amizades entre usuários.
   - `id`, `requester_id` e `addressee_id` (chaves para `users.id`).
   - `status` (`VARCHAR(20)`) — `PENDENTE` (aguardando resposta), `ACEITO` ou `RECUSADO`.
   - `created_at` e `updated_at` (`TIMESTAMP`).
4. **Modelo `UserAchievement` ([`database/models/UserAchievement.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/database/models/UserAchievement.js)) — Tabela `user_achievements`**: troféus já desbloqueados.
   - `id`, `user_id` e `username`.
   - `achievement_key` (`VARCHAR(60)`) — Identificador da conquista no catálogo.
   - `tier` (`VARCHAR(20)`) — `PRATA`, `OURO` ou `RARA`.
   - `unlocked_at` (`TIMESTAMP`).

### 3.3. Catálogo de Conquistas ([`database/achievementsCatalog.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/database/achievementsCatalog.js))
O catálogo oficial define os **10 troféus** do jogo. O painel e a API leem a lista a partir dele, então novas conquistas são adicionadas em um único lugar.

| Nível | Chave | Título | Regra |
| :--- | :--- | :--- | :--- |
| Prata | `prata_fase1_3min` | Velocista da Floresta | Terminar a primeira fase em até 3 minutos. |
| Prata | `prata_20_inimigos` | Caçador das Sombras | Eliminar 20 inimigos em uma partida. |
| Prata | `prata_primeiro_boss` | Algoz do Guardião | Derrotar o primeiro chefe (Guardião Mascarado). |
| Prata | `prata_zerar_jogo` | Mago Vitorioso | Zerar o jogo pela primeira vez. |
| Ouro | `ouro_zerar_sem_morrer` | Imortal de DEVES | Zerar o jogo inteiro sem morrer nenhuma vez (única que exige `mortes === 0`). |
| Ouro | `ouro_100_inimigos` | Exterminador Lendário | Eliminar **40** inimigos em uma partida (a chave interna manteve o nome antigo para não invalidar troféus já salvos). |
| Ouro | `ouro_fase1_1min` | Relâmpago da Floresta | Zerar a primeira fase em menos de 1 minuto. |
| Ouro | `ouro_zerar_3min` | Mago Relâmpago | Zerar o jogo inteiro em menos de 3 minutos. |
| Ouro | `ouro_top5_global` | Lenda do Top 5 | Entrar no Top 5 Global ao zerar o jogo (conquista fixa). |
| Rara | `rara_top1_global` | Soberano de DEVES (Top 1) | Alcançar o 1º lugar do Top 5 Global (conquista fixa). |

Regras gerais: as conquistas (exceto "Imortal de DEVES") podem ser obtidas mesmo morrendo, desde que não haja **Game Over**, que reinicia o avanço da partida. As duas conquistas de Top Global são concedidas apenas pelo servidor ao registrar a pontuação e não podem ser solicitadas pelo cliente (a rota de desbloqueio devolve `403`).

### 3.4. Proteção de Dados no Versionamento ([`.gitignore`](file:///d:/Projeto%20Game/Castlevania-kaboom/.gitignore))
O arquivo `.gitignore` foi configurado para impedir que volumes do PostgreSQL (`pgdata/`, `database/data/`), backups/dumps (`*.dump`, `*.sql.gz`, `*.bak`), bancos locais (`*.db`, `*.sqlite`) e variáveis sensíveis (`.env`) sejam salvos no repositório Git.

---

## 4. Especificação das APIs RESTful ([`server.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/server.js))

### 4.1. Autenticação, Sessão e Administração
| Método | Rota | Descrição Técnica |
| :--- | :--- | :--- |
| `POST` | `/api/register` | Valida campos obrigatórios, verifica duplicidade de `username` ou `email` via `User.findOne({ where: { [Op.or]: [...] } })`, gera hash `bcrypt` e cria o registro com `User.create()`. |
| `POST` | `/api/login` | Autentica o usuário via `User.findOne` e `bcrypt.compare`. Emite um `sessionToken` único e retorna o `serverBootId` da instância ativa do servidor. |
| `POST` | `/api/session/check` | Verifica se o `serverBootId` coincide com a instância atual do servidor e se a sessão não ultrapassou o limite de 2 minutos de inatividade/aba fechada. |
| `POST` | `/api/session/tab-close` | Recebe notificação assíncrona (`navigator.sendBeacon`) quando o usuário fecha a aba, iniciando a contagem do prazo de tolerância de 2 minutos. |
| `POST` | `/api/logout` | Remove imediatamente o `sessionToken` do mapa `activeSessions`. |
| `GET` | `/api/admin/users` | Rota protegida que valida o cabeçalho `x-session-token` e permite acesso **somente** ao administrador `overlord 1` (retornando `403 Forbidden` para qualquer outro usuário). |

### 4.2. Amigos e Notificações
Todas as rotas abaixo exigem sessão válida (`x-session-token`).

| Método | Rota | Descrição Técnica |
| :--- | :--- | :--- |
| `GET` | `/api/users/search` | Pesquisa usuários por nome (`tipo=nome`, retorna todos os correspondentes) ou por ID único, indicando a relação de cada resultado com o usuário logado (`AMIGO`, solicitação pendente ou nenhuma). |
| `POST` | `/api/friends/request` | Envia uma solicitação de amizade (`targetUserId`), criando um registro `PENDENTE` e recusando duplicatas ou auto-solicitações. |
| `GET` | `/api/notifications` | Lista as solicitações pendentes recebidas pelo usuário (base do sino 🔔 e da contagem de notificações no topo do portal). |
| `POST` | `/api/friends/respond` | Aceita ou recusa uma solicitação (`requestId` e `action` = `ACEITAR` ou `RECUSAR`), atualizando o `status` para `ACEITO` ou `RECUSADO`. |
| `GET` | `/api/friends` | Lista os amigos aceitos. |
| `DELETE` | `/api/friends/:friendId` | Desfaz a amizade. |
| `GET` | `/api/friends/scores` | Retorna **apenas o melhor registro de cada amigo aceito**: se zerou o jogo, se sofreu Game Over, o tempo, a parte em que parou ou concluiu e a porcentagem de progresso. |

### 4.3. Conquistas
| Método | Rota | Descrição Técnica |
| :--- | :--- | :--- |
| `GET` | `/api/achievements` | Devolve o catálogo completo marcando quais troféus o usuário já desbloqueou (com data) e os totais por nível (Prata, Ouro, Rara). Mantém compatibilidade com registros antigos de "50 inimigos". |
| `POST` | `/api/achievements/unlock` | Desbloqueia um troféu do jogo (`achievementKey`, `mortesNaPartida`, `gameOver`). Recusa chave desconhecida (`400`), pedido após Game Over (`400`), "Imortal de DEVES" com mortes diferentes de zero (`400`) e as conquistas de Top Global (`403`). Responde `201` quando é novo e `200` quando já existia. |

### 4.4. Pontuações e Rankings
| Método | Rota | Descrição Técnica |
| :--- | :--- | :--- |
| `POST` | `/api/score` | Registra um evento da partida enviado pelo Kaboom.js (`status`, `tempoSegundos`, `fase`, `mortes`, `inimigosEliminados`, `progressoFase`, `progressoPercentual`, `parteConcluida`). Quando o status é `ZEROU`, calcula a posição no Top 5 e concede automaticamente `ouro_top5_global` e, em 1º lugar, `rara_top1_global`, devolvendo os troféus novos na resposta. |
| `GET` | `/api/scores` | Retorna o **Top 5 Global**: quem zerou o jogo, ordenado por `[['tempo_segundos', 'ASC'], ['criado_em', 'ASC']]`, com data do registro. |
| `GET` | `/api/scores/user/:username` | Retorna as últimas 10 partidas/eventos do jogador, com fase, mortes, inimigos eliminados e progresso. |
| `GET` | `/api/scores/user/:username/summary` | Resumo pessoal: quantidade de vezes que zerou, fases concluídas, mortes, Game Overs, melhor progresso e melhor tempo detalhado. |

---

## 5. Segurança de Sessão e Controle de Acesso

1. **Invalidação de Sessão ao Fechar o Servidor:**
   - Na inicialização do `server.js`, é gerado em memória o identificador `SERVER_BOOT_ID = crypto.randomUUID()`.
   - O script [`portal-auth.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/web/js/portal-auth.js) executa um *heartbeat* a cada 3 segundos nas páginas `dashboard.html` e `play.html`.
   - Caso o servidor seja encerrado, o jogo é imediatamente interrompido na tela e a sessão local é apagada; quando o servidor volta a ficar online, o usuário é redirecionado automaticamente para `/login.html`.
2. **Tolerância de 2 Minutos ao Fechar a Aba:**
   - Ao fechar ou sair da aba (`pagehide` / `beforeunload`), o cliente grava `tabClosedAt` e notifica `/api/session/tab-close`.
   - Se o jogador reabrir a aba em **até 2 minutos** (e o servidor não tiver sido reiniciado), sua sessão é preservada sem exigir novo login.
   - Caso passem **mais de 2 minutos** (`120.000 ms`), tanto o cliente quanto o servidor invalidam a sessão e exigem novo login.
3. **Permissão Exclusiva de Administrador (`overlord 1`):**
   - A função `isUsuarioAdmin(username)` garante que apenas `overlord 1` visualize o botão **👑 Painel Admin (Usuários)** no Dashboard e tenha autorização na API `/api/admin/users`.
4. **Rotas Sociais Autenticadas:** Pesquisa, amizades, notificações, tempos de amigos e troféus usam o middleware `autenticarSessao`, que identifica o usuário pelo token de sessão (nunca por dados enviados no corpo da requisição).
5. **Limitação conhecida:** o registro de pontuação e de troféus parte do próprio navegador. As regras que dependem do estado do jogo (tempo, mortes, inimigos) não são revalidadas no servidor, que valida apenas as regras de Top Global e de Game Over.

---

## 6. Portal Web: Amigos, Notificações e Troféus
- **Barra superior:** a página de jogo (`play.html`) e o painel exibem os ícones 🔔 (notificações), 👥 (amigos) e o ícone de troféus, com contadores (*badges*) atualizados por [`portal-auth.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/web/js/portal-auth.js). O nome do jogador aparece acompanhado do seu **ID único**.
- **Amigos:** pesquisa por nome ou por ID, envio de solicitações, aceite/recusa pelas notificações, remoção de amigos e lista com o **melhor tempo de cada amigo** (zerou ou Game Over, parte em que parou e porcentagem).
- **Troféus:** o Dashboard organiza as conquistas em três grades (Rara, Prata e Ouro) com contador geral (`N / 10 conquistados`) e um modal acessível pelo ícone de troféus da barra superior (também presente na página de jogo).
- **Rankings:** o Dashboard mostra o Top 5 Global (melhores tempos de quem zerou o jogo), o histórico recente e o resumo pessoal do jogador.

---

## 7. Engenharia do Jogo 2D (Kaboom.js)

### 7.1. Carregamento e Otimização de Mapas ([`frontend/js/mapa.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/frontend/js/mapa.js))
- **Divisão em Chunks (`1024x1024 px`):** Em vez de criar milhares de objetos individuais de tile, as camadas visuais do Tiled (`.tmj`) são pré-desenhadas em *canvases* de `1024x1024` pixels e cacheadas em memória.
- **Mesclagem de Sólidos e Extração de Rampas:** Tiles adjacentes da camada `solidos` são fundidos em retângulos únicos (`mesclarSolidos`), enquanto degraus de até 16px são convertidos em rampas poligonais suaves (`extrairRampas` + simplificação de linha de Douglas-Peucker).

### 7.2. Física e Estabilidade ([`frontend/js/fisica.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/frontend/js/fisica.js) e [`main.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/frontend/js/main.js))
- **Empurrões sem atravessar paredes:** `deslocarSemAtravessar(obj, dx, dy)` aplica o empurrão (*knockback*) em passos curtos de 3 px, testando o contorno da caixa de colisão contra os sólidos (`ground`). Assim, o personagem, os inimigos e a cabeça do Lich não são teletransportados para dentro de paredes finas (as bordas dos morros têm de 8 a 16 px). Substitui as somas diretas em `pos.x`.
- **Trava de tempo por quadro:** o Kaboom usa o tempo real entre quadros como `dt` da física, sem limite. Para impedir que um engasgo do navegador (montagem do mapa, decodificação de áudio, coletor de lixo, outro programa pesado) faça tudo cair e atravessar o chão, `main.js` envolve `requestAnimationFrame` com um relógio virtual que nunca avança mais que **25 ms** por quadro (jogo em câmera lenta no engasgo, em vez de falha de colisão).
- **Velocidade máxima:** jogador, esqueletos e lobos usam `body({ maxVelocity: 1200 })`.
- O laço do jogo roda inteiramente no navegador: Docker, banco de dados e servidor não influenciam a física.

### 7.3. Cenas, Entidades e Mecânicas ([`frontend/js/cenas/game.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/frontend/js/cenas/game.js))
- **Jogador ([`jogador.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/frontend/js/entidades/jogador.js)):** Possui hitbox poligonal estreita nos pés para caminhar suavemente em rampas, ataque lateral com espada (`Z`), golpe aéreo para baixo com impulso (`Z + Baixo`), disparo de bola de fogo com consumo de mana (`X`) e voo temporário ou infinito com o item Asas (`S`).
- **Inimigos e Chefes (`entidades/`):**
  - **Esqueletos (`esqueletos.js`):** Ao terem o HP zerado, desmontam em uma pilha de ossos e revivem após 10 segundos.
  - **Lobos (`lobo.js`):** Perseguição terrestre veloz com ataque a até **150 px**. A verificação do jogador usa um tempo de espera (*debounce*) para evitar a alternância rápida entre as animações de espera e corrida. Quando uma parede ou outro lobo bloqueia o caminho, o lobo fica na animação de espera (lobo sentado, de 8 quadros) e volta a perseguir quando o obstáculo some (por exemplo, ao eliminar o lobo da frente da fila). Os lobos colidem entre si por caixas de colisão reduzidas; um lobo sobreposto escorrega para o lado e, se uma parede o impedir de chegar ao chão, tenta correr para o lado oposto.
  - **Corvos (`corvos.js`):** Voo senoidal entre zonas de folhagem com explosão no impacto.
  - **Guardião Mascarado (`guardiao.js`):** Chefe de 2 fases da Floresta (`level-1`). Ao atingir 50% de vida, perde a máscara e passa a executar saltos teleguiados com dano de impacto no pouso.
  - **Lich (`lich.js`):** Chefe final da Caverna (`level-2`) com **2 fases de combate**.
    - *Fase 1 (vida acima de 50%):* alterna projéteis sombrios com áudio espacial e feixes de raio vertical precedidos por aviso luminoso, com um ataque a cada 3 s.
    - *Fase 2 (vida igual ou abaixo de 50%):* a cabeça se separa do corpo (sprites próprios de corpo sem cabeça e de cabeça girando) e voa em movimentos erráticos, preferindo ficar do lado do jogador oposto ao corpo e evitando se aproximar dele. Após 1 s de voo errático (com aviso visual de 0,25 s, em que a cabeça desacelera e pisca em vermelho), investe na direção do jogador, causando **25 de dano** apenas durante a investida, e repete o ciclo. **Só a cabeça recebe dano** (espada, golpe para baixo e bola de fogo); atacar o corpo apenas o empurra, sem dano. O corpo mantém os mesmos ataques com intervalo reduzido para **1,6 s**, e o raio passa a ser **triplo** (três raios lado a lado, espaçados em 110 px, com o do meio na posição do jogador). A cabeça não entra em sólidos, pausa junto com o jogo e é destruída quando o Lich morre. Os parâmetros ficam no objeto `FASE2` de `lich.js`.
- **Cronômetro, Estatísticas e Progresso:**
  - O cronômetro na HUD contabiliza apenas o tempo efetivo de jogo (pausando no menu `ESC`) e persiste na transição da Fase 1 para a Fase 2.
  - A cena acompanha mortes, inimigos eliminados e o maior progresso da partida, repassados entre as cenas (jogo, morte, game over e vitória). Cada evento (`MORTE`, `GAME_OVER`, `FASE_CONCLUIDA`, `ZEROU`) é enviado a `/api/score`.
  - **Progresso percentual:** a Fase 1 vale até 40% do jogo e a Fase 2 o restante (100% ao zerar). Dentro dos chefes o avanço é calculado pela vida restante, e a 1ª e a 2ª fase de combate de um mesmo chefe nunca recebem a mesma porcentagem. A tela de morte exibe o progresso da fase e do jogo.
  - **Troféus no jogo:** `desbloquearConquista()` chama `/api/achievements/unlock` e exibe um aviso central ao ganhar um troféu.
- **Modos de teste (sem registro):**
  - **`godmod`:** digitar `godmod` no menu ou durante a partida ativa imortalidade completa e o item **Asas** com tempo de voo infinito. Enquanto ativo, **nada é registrado**: tempo, estatísticas, progresso e troféus não são enviados ao servidor, e a HUD exibe "GODMOD ATIVO - SEM REGISTRO". O estado persiste nas cenas até a página ser recarregada.
  - **Seleção de fases (`ABACABB`):** digitar o código no menu abre um submenu para escolher a fase. A partida roda em **modo livre**: o tempo não entra nos melhores tempos nem no histórico e os troféus não são concedidos; as telas de morte e vitória indicam "tempo não registrado" e a HUD mostra o aviso de modo livre, abaixo do aviso de godmod quando os dois estão ativos.

---

## 8. Aplicativo Web (PWA)
O portal e o jogo podem ser instalados como um aplicativo web. O app é a mesma aplicação servida por `server.js`, aberta em uma janela própria (sem barra do navegador) e com ícone no menu Iniciar. Nada da lógica do jogo ou da API foi alterado para isso.

### 8.1. Arquivos
| Arquivo | Função |
| :--- | :--- |
| [`web/pages/manifest.webmanifest`](file:///d:/Projeto%20Game/Castlevania-kaboom/web/pages/manifest.webmanifest) | Nome (`DEVES: O Despertar do Mago`), `display: standalone`, `start_url` (`/login.html?origem=app`), cores do tema (`#0a0a0c`), ícones e atalhos "Jogar" e "Painel". |
| [`web/pages/icons/`](file:///d:/Projeto%20Game/Castlevania-kaboom/web/pages/icons) | Ícones 192 e 512 px, versão *maskable* (Android), `apple-touch-icon` (iOS) e favicon, criados a partir do sprite do mago. |
| [`web/pages/sw.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/web/pages/sw.js) | *Service worker* com as estratégias de cache descritas abaixo. |
| [`web/pages/offline.html`](file:///d:/Projeto%20Game/Castlevania-kaboom/web/pages/offline.html) | Tela "Sem conexão com o servidor", exibida quando o servidor não responde. |
| [`web/js/pwa.js`](file:///d:/Projeto%20Game/Castlevania-kaboom/web/js/pwa.js) | Registra o service worker e controla os botões de instalação. |
| `aplicar-pwa.js` | Script de apoio que acrescenta as tags do app às páginas e a rota `/sw.js` ao `server.js` de um projeto existente, sem sobrescrever arquivos (idempotente). |

As páginas `login.html`, `register.html`, `dashboard.html`, `play.html` e `offline.html` recebem no `<head>` o `theme-color`, o link do manifesto, os ícones, as metatags de iOS e o script `pwa.js`. O `server.js` ganhou a rota `GET /sw.js`, que responde com `Cache-Control: no-cache` para que atualizações do service worker cheguem imediatamente.

### 8.2. Estratégia do Service Worker
- **Nunca intercepta** requisições `POST`, `/api/*`, requisições com cabeçalho `Range` (áudio em partes) e recursos de outras origens (por exemplo, o Kaboom carregado do unpkg). Login, sessão, ranking, amigos e troféus sempre consultam o servidor.
- **Páginas, scripts, estilos e mapas** (`html`, `js`, `css`, `tmj`): rede primeiro, usando o cache apenas como reserva. Assim, uma nova versão do jogo é sempre entregue em vez de uma cópia antiga.
- **Imagens, sons e fontes:** respondem do cache e se atualizam em segundo plano (*stale-while-revalidate*), o que acelera o carregamento dos sprites.
- **Navegação sem servidor:** exibe `offline.html`.
- **Versionamento de cache:** a constante `VERSAO` (atualmente `deves-v1`) nomeia os caches; ao alterá-la, os caches antigos são apagados na ativação.

### 8.3. Instalação pelo usuário
- A página inicial (`login.html`) tem o botão **"📲 Instalar app"** (`data-instalar-app`). Quando o navegador libera a instalação (evento `beforeinstallprompt`), o clique abre diretamente a janela de instalação, que apenas pede a permissão do usuário.
- Se o navegador não liberar, o botão exibe um aviso com a causa detectada (endereço fora de `localhost`/HTTPS, service worker não registrado, manifesto ou ícone não encontrado, app já instalado) e o passo a passo para Chrome, Edge ou iOS.
- Nas demais páginas, um botão flutuante aparece quando a instalação é possível (exceto em `play.html`, para não cobrir o jogo). Se o app já está instalado, os botões ficam ocultos.
- Alternativas manuais: ícone de instalar na barra de endereço ou menu ⋮ → "Transmitir, salvar e compartilhar" → "Instalar página como app" (Chrome); menu ⋯ → "Aplicativos" (Edge).

### 8.4. Requisitos e limitações
- O navegador só oferece instalação em `localhost` ou em **HTTPS**. Acessar por IP da rede (`http://192.168...`) não permite instalar.
- **Janelas anônimas não permitem instalar** apps no Chrome (a opção "Instalar página como app" não aparece).
- O app instalado é apenas uma janela do site: o **servidor (`npm start`) e o banco (Docker) precisam estar em execução**. Com o servidor desligado aparece a tela de "Sem conexão". Não há jogo offline, pois login, ranking e partidas dependem da API.
- O app sempre abre o `frontend/` presente na pasta do projeto no servidor; portanto, o jogo exibido é o da versão que está nessa pasta. Para atualizar o jogo, atualiza-se a pasta do projeto (e, se necessário, limpa-se o cache do site em F12 → Application → Storage).

---

## 9. Execução do Projeto
1. Iniciar o Docker e subir o banco: `npm run db:up` (ou `docker compose -f database/docker-compose.yml up -d`). O PostgreSQL fica disponível na porta **5433**.
2. Instalar as dependências com `npm install` e iniciar o servidor com `npm start` (`http://localhost:3000`).
3. Criar um usuário no portal e fazer login para jogar.
4. Opcionalmente, instalar o app pelo botão "Instalar app" da tela de login (em janela normal do navegador). O app abre como janela própria, mas o servidor e o banco continuam sendo necessários.

Observações operacionais:
- Se o servidor exibir `ECONNREFUSED 127.0.0.1:5433`, o contêiner do Postgres não está em execução.
- O jogo exige **WebGL** no navegador. Com a aceleração de hardware desativada, o console exibe `Cannot read properties of null (reading 'createShader')` e a tela fica em branco.
- Após `git merge` ou `git pull`, procure por marcadores de conflito (`<<<<<<<`) nos arquivos antes de executar o jogo; um marcador esquecido em `game.js` ou `menu.js` impede o carregamento do módulo (`Unexpected token '<<'`).

---

## 10. Trabalhos Futuros
- Distribuir um executável desktop (por exemplo, com Electron) para dispensar o `npm start` e o terminal; o PWA já cobre a instalação como app, mas ainda depende do servidor. O ponto de maior impacto é o banco de dados: substituir o Postgres em Docker por um banco embarcado (SQLite) para uso local, ou apontar o aplicativo para um servidor online para manter rankings e amigos compartilhados.
- Validar no servidor os dados de partida enviados por `/api/score` e `/api/achievements/unlock` (tempo, mortes e inimigos), para dificultar requisições forjadas.
- Criar um script de inicialização (`iniciar.bat`) que suba o banco, o servidor e abra o app com um duplo clique.
- Revisar o armazenamento de `password_plain` e a criação automática do usuário administrador.
