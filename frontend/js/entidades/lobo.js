import { BALANCEAMENTO } from "../balanceamento.js";

// ===== PAREDES E ESPERA =====
// O lobo corre na direção do jogador, mas se há uma parede na frente ele não tem como passar:
// em vez de ficar correndo contra ela, senta ("lobo_parado") e espera. Assim que o jogador
// muda de lado (ou o caminho fica livre) ele volta a correr. Se não há parede (por exemplo,
// uma borda de plataforma), ele segue em frente e cai até o jogador, como antes.
const ESCALA_CORRENDO = 0.5;
const ESCALA_PARADO = 0.38;      // a arte do lobo sentado é maior que a do lobo correndo
const ALTURAS_SONDA = [28, 50];  // px acima dos pés onde procuramos parede (acima dos degraus de rampa)
const MARGEM_PAREDE = 6;         // px depois da ponta do corpo em que a sonda olha
const MARGEM_SENTADO = 10;       // px extras da sonda de parede enquanto está sentado (histerese)
// Lobos colidem entre si. Se um cair/pular em cima de outro, escorrega para o lado e desce
const SOBREPOSICAO_X = 40;       // px: diferença máxima de x para estar "em cima" do outro
const EMPILHADO_MIN = 20;        // px: quanto os pés precisam estar acima dos pés do outro
const EMPILHADO_MAX = 110;       // px: acima disso é só um lobo mais alto no cenário, não empilhado
const TEMPO_ESCORREGAR = 0.25;   // s de empurrão lateral
const VEL_ESCORREGAR = 280;      // px/s do empurrão lateral
// Caixa de colisão do lobo, bem menor que o desenho (largura x altura em px do mundo). Sem isso a caixa
// é a célula inteira do sprite (~126x73 correndo) e os lobos se travam/empilham mesmo bem afastados.
const CAIXA_LARGURA = 80;
const CAIXA_ALTURA = 60;
const DISTANCIA_CHEGADA = 14;    // px: já está embaixo/em cima do jogador, não adianta andar mais
const DISTANCIA_SAIDA = 30;      // px: para voltar a andar depois de "chegar" (evita ficar alternando)
const TEMPO_TRAVADO = 0.35;      // s correndo sem sair do lugar = bateu em algo que a sonda não viu
const TEMPO_TROCA = 0.5;         // s que a nova situação precisa durar para trocar entre correr e esperar
const DISTANCIA_SOLTAR = 120;     // px: se o jogador andou isso desde que o lobo travou, a situação mudou: tenta de novo
const TEMPO_QUEDA = 0.15;        // s fora do chão para valer como queda (ignora piscadas do isGrounded)
const DISTANCIA_FILA = 80;       // px: lobo parado logo à frente (mesmo sentido) = fila, espera atrás dele
const ALTURA_FILA = 40;          // px: diferença de altura máxima para considerar o outro lobo "na frente"

// Muda sempre que um lobo morre ou some: o caminho dos outros pode ter ficado livre
let geracaoLobos = 0;

// Caixa de colisão (com os pés na base) para a escala atual do sprite: o polígono é em coordenadas do
// sprite, então divide-se pela escala para ter sempre o mesmo tamanho no mundo.
function caixaLobo(escala) {
    if (typeof Polygon !== "function") return null;  // sem Polygon: usa a caixa padrão do sprite
    const meia = CAIXA_LARGURA / 2 / escala, alto = CAIXA_ALTURA / escala;
    return new Polygon([vec2(-meia, -alto), vec2(meia, -alto), vec2(meia, 0), vec2(-meia, 0)]);
}

// frontend/entidades/lobos.js
export function criarLobo(spawnX, spawnY) {
    const lobo = add([
        sprite("lobo_correndo", { anim: "walk" }),
        pos(spawnX, spawnY),
        area({ shape: caixaLobo(ESCALA_CORRENDO), offset: vec2(0, 10) }),
        body({ maxVelocity: 1200 }), // limita a velocidade de queda
        anchor("bot"), 
        scale(0.5), 
        "enemy", 
        "lobo",
        {
            dir: 1,
            speed: 170, 
            isAttacking: false,
            isDead: false,
            isLobo: true,
            hp: BALANCEAMENTO.vida.lobo,
            maxHp: BALANCEAMENTO.vida.lobo
        }
    ]);

    let desdeEscorregao = 99; // s desde o fim do último escorregão
    let escorregando = 0;    // s restantes do escorregão
    let dirEscorrega = 1;
    let parado = false;      // true = sprite de espera
    let tempoNoAr = 0;       // s seguidos fora do chão
    let tempoTroca = 0;      // s que a situação desejada (esperar/correr) vem durando
    lobo.emperrado = false;  // true = está tentando andar e não sai do lugar
    lobo.querParar = false;  // o que o lobo "quer" fazer agora (os outros lobos olham isto para formar fila)
    let travadoPor = null;   // lobo (ou corpo) que travou este lobo, se foi isso
    let travadoPos = null;   // posição do jogador quando o lobo travou
    let geracaoVista = geracaoLobos;
    let travadoDir = 0;      // lado (-1 ou 1) em que o lobo travou; 0 = livre
    let chegou = false;      // já está na mesma coluna do jogador
    let tentouMover = false; // no frame anterior tentou andar no chão
    let semProgresso = 0;    // s tentando andar sem sair do lugar
    let ultX = spawnX;

    // Limites do corpo do lobo no mundo. A largura é medida UMA vez, com o sprite de correr, e
    // reaproveitada: o sprite sentado tem outro tamanho (e portanto outra caixa de colisão), e se a
    // checagem de parede usasse a caixa atual, sentado ele "deixaria de ver" a parede, voltaria a
    // correr, bateria nela, sentaria de novo... (o ciclo idle/correndo de 1 quadro).
    let meiaLargura = 0;
    function limitesCorpo() {
        if (!meiaLargura && !parado) {
            try {
                const f = lobo.worldArea();
                if (f && f.pts && f.pts.length) {
                    const xs = f.pts.map(p => p.x);
                    meiaLargura = Math.max(lobo.pos.x - Math.min(...xs), Math.max(...xs) - lobo.pos.x);
                }
            } catch (e) { /* usa a estimativa */ }
        }
        const m = meiaLargura || 40;
        return { esq: lobo.pos.x - m, dir: lobo.pos.x + m, base: lobo.pos.y };
    }

    // Outro lobo vivo logo abaixo, com este apoiado nele?
    function loboEmbaixo() {
        return get("lobo").find(o => {
            if (o === lobo || o.isDead || !o.exists()) return false;
            const h = o.pos.y - lobo.pos.y;   // positivo: o outro está mais baixo
            return Math.abs(o.pos.x - lobo.pos.x) < SOBREPOSICAO_X && h > EMPILHADO_MIN && h < EMPILHADO_MAX;
        }) || null;
    }

    // Há uma parede (sólido alto demais para subir) logo na frente, no lado "dirX"?
    function haParedeAdiante(dirX) {
        const c = limitesCorpo();
        // sentado, olha um pouco mais longe (histerese): evita voltar a correr por uma folga de poucos px
        const x = (dirX > 0 ? c.dir : c.esq) + dirX * (parado ? MARGEM_PAREDE + MARGEM_SENTADO : MARGEM_PAREDE);
        const chao = get("ground");
        return ALTURAS_SONDA.some(h => chao.some(g => g.hasPoint(vec2(x, c.base - h))));
    }

    // Outro lobo vivo logo à frente, indo para o mesmo lado? (nearOnly: só os que estão ao alcance da fila)
    function loboAdiante(soBloqueando) {
        return get("enemy").some(o => {
            if (o === lobo || !o.isLobo) return false;
            // o corpo de um lobo morto ainda ocupa espaço até sumir: barra o caminho como um lobo parado
            if (!o.isDead && o.dir !== lobo.dir) return false;
            const frente = (o.pos.x - lobo.pos.x) * lobo.dir;
            if (!(frente > 0 && frente < DISTANCIA_FILA && Math.abs(o.pos.y - lobo.pos.y) < ALTURA_FILA)) return false;
            return !soBloqueando || o.isDead || o.querParar || o.emperrado;
        });
    }
    // Qual lobo (vivo ou corpo) está logo à frente, se houver
    function obstaculoLobo() {
        return get("enemy").find(o => o !== lobo && o.isLobo
            && (o.pos.x - lobo.pos.x) * lobo.dir > 0 && (o.pos.x - lobo.pos.x) * lobo.dir < DISTANCIA_FILA
            && Math.abs(o.pos.y - lobo.pos.y) < ALTURA_FILA) || null;
    }
    // Há um lobo à frente que não está saindo do lugar (parado, esperando ou empurrando algo)? Entra na fila.
    function haLoboParadoAdiante() { return loboAdiante(true); }
    function haLoboAdiante() { return loboAdiante(false); }

    // Só troca entre correr e esperar depois que a nova situação durar TEMPO_TROCA (evita piscar)
    function decidir(querParar, imediato) {
        lobo.querParar = querParar;
        if (querParar === parado) { tempoTroca = 0; return; }
        if (querParar && imediato) { tempoTroca = 0; entrarParado(); return; }   // obstáculo: não corre no lugar
        tempoTroca += dt();
        if (tempoTroca >= TEMPO_TROCA) {
            tempoTroca = 0;
            if (querParar) entrarParado(); else sairParado();
        }
    }

    function entrarParado() {
        if (parado) return;
        parado = true;
        const virado = lobo.flipX;
        lobo.use(sprite("lobo_parado"));
        lobo.use(scale(ESCALA_PARADO));
        lobo.area.shape = caixaLobo(ESCALA_PARADO);
        lobo.play("idle");
        lobo.flipX = virado;
    }

    function sairParado() {
        if (!parado) return;
        parado = false;
        const virado = lobo.flipX;
        lobo.use(sprite("lobo_correndo"));
        lobo.use(scale(ESCALA_CORRENDO));
        lobo.area.shape = caixaLobo(ESCALA_CORRENDO);
        lobo.play("walk");
        lobo.flipX = virado;
    }

    // Adicionado: Evento de morte do lobo com animação e áudio
    lobo.on("death", () => {
        if (lobo.isDead) return;
        
        // Marca como morto (isso já paralisa a perseguição e os ataques no onUpdate)
        lobo.isDead = true; 
        geracaoLobos++;
        
        play("som_lobo_morte", { volume: 0.6 });

        // 1. Troca para a textura de morte
        lobo.use(sprite("lobo_morrendo"));
        
        // 2. Garante que a escala e o espelhamento voltem ao normal 
        // --- AUMENTE A ESCALA AQUI (Exemplo: 0.75) ---
        lobo.use(scale(0.75)); 
        
        lobo.flipX = lobo.dir < 0;
        
        // 3. Remove a tag "enemy" da física e ignora o jogador para o corpo não atrapalhar a movimentação
        lobo.use(area({ collisionIgnore: ["player", "ataqueJogador", "ataqueBaixoJogador", "lobo"] }));

        // 4. Inicia a animação de morte
        lobo.play("morte");
        
        // 5. Destrói o lobo do cenário apenas quando a animação de morte terminar
        lobo.onAnimEnd((anim) => {
            if (anim === "morte") {
                // Aguarda um pequeno instante de 0.5s com o corpo no chão antes de sumir
                wait(0.5, () => {
                    destroy(lobo);
                    geracaoLobos++;
                });
            }
        });
    });

    lobo.onUpdate(() => {
        if (lobo.isDead) return;

        // Escorregão: apoiado em outro lobo? Sai para o lado para chegar ao chão. Começa pelo lado oposto
        // ao centro do lobo de baixo, evita lado com parede e, se a tentativa anterior não o levou ao
        // chão, tenta o lado contrário.
        if (escorregando > 0) {
            escorregando -= dt();
            if (haParedeAdiante(dirEscorrega)) dirEscorrega = -dirEscorrega;   // bateu na parede: vai para o outro lado
            lobo.move(VEL_ESCORREGAR * dirEscorrega, 0);
            if (escorregando <= 0) desdeEscorregao = 0;
            return;
        }
        desdeEscorregao += dt();
        if (!lobo.isAttacking && lobo.isGrounded()) {
            const abaixo = loboEmbaixo();
            if (abaixo) {
                const jog = get("player")[0];
                const dx = lobo.pos.x - abaixo.pos.x;
                let dirNova = Math.abs(dx) > 2 ? Math.sign(dx) : (jog && jog.pos.x < lobo.pos.x ? -1 : 1);
                if (desdeEscorregao < 0.6) dirNova = -dirEscorrega;          // a última tentativa não deu certo
                else if (haParedeAdiante(dirNova)) dirNova = -dirNova;       // parede desse lado: já começa pelo outro
                dirEscorrega = dirNova;
                escorregando = TEMPO_ESCORREGAR;
                sairParado();
                lobo.querParar = false;
                tempoTroca = 0; semProgresso = 0; tentouMover = false;
                lobo.flipX = dirEscorrega < 0;
                return;
            }
        }

        // Travado? (tentou andar e quase não saiu do lugar). Só zera quando ele realmente anda:
        // no motor o isGrounded() oscila quando o lobo empurra parede/outro lobo.
        const deslocou = Math.abs(lobo.pos.x - ultX);
        ultX = lobo.pos.x;
        if (deslocou >= lobo.speed * dt() * 0.15) semProgresso = 0;
        else if (tentouMover) semProgresso += dt();
        lobo.emperrado = semProgresso > 0.15;
        tentouMover = false;
        if (semProgresso > TEMPO_TRAVADO && !haLoboAdiante()) {
            travadoDir = lobo.dir;
            const jog = get("player")[0];
            travadoPos = jog ? { x: jog.pos.x, y: jog.pos.y } : null;
            travadoPor = obstaculoLobo();   // (preso num lobo da frente é tratado pela fila, que se solta sozinha)
            semProgresso = 0;
        }

        // Quando o lobo está atacando e está no ar, aplicamos um movimento contínuo no eixo X
        if (lobo.isAttacking) {
            if (!lobo.isGrounded()) {
                lobo.move(300 * lobo.dir, 0); 
            }
            return; 
        }

        const player = get("player")[0];
        if (player) {
            const distX = player.pos.x - lobo.pos.x;
            const distY = Math.abs(player.pos.y - lobo.pos.y);

            lobo.dir = distX > 0 ? 1 : -1;
            lobo.flipX = lobo.dir < 0;

            const noChao = lobo.isGrounded();
            if (travadoDir !== 0 && travadoDir !== lobo.dir) travadoDir = 0; // o jogador mudou de lado
            // travou por causa de um lobo que morreu e sumiu: caminho livre, volta a correr
            if (travadoDir !== 0 && travadoPor && !travadoPor.exists()) travadoDir = 0;
            // outro lobo morreu/sumiu, ou o jogador andou bastante: a situação mudou, tenta de novo
            if (travadoDir !== 0 && (geracaoVista !== geracaoLobos
                || (travadoPos && Math.hypot(player.pos.x - travadoPos.x, player.pos.y - travadoPos.y) > DISTANCIA_SOLTAR))) travadoDir = 0;
            geracaoVista = geracaoLobos;
            if (travadoDir === 0) { travadoPor = null; travadoPos = null; }
            const podeAtacar = Math.abs(distX) < 150 && distY < 150 && noChao;

            let querParar = false;
            if (!noChao) {
                // No ar: o isGrounded() pisca quando o lobo empurra algo, então só conta como queda
                // de verdade se durar um pouco; até lá mantém o estado (e o contador) como está.
                tempoNoAr += dt();
                if (tempoNoAr > TEMPO_QUEDA) {
                    tempoTroca = 0;
                    lobo.querParar = false;
                    sairParado();
                } else if (parado) {
                    return;                  // piscada do isGrounded(): continua sentado, sem deslizar
                }
            } else {
                tempoNoAr = 0;
                // Espera se: há parede na frente, há outro lobo parado na frente (fila),
                // ou já está na coluna do jogador e ele está longe demais para o ataque
                chegou = Math.abs(distX) < (chegou ? DISTANCIA_SAIDA : DISTANCIA_CHEGADA);
                const fila = haLoboParadoAdiante();
                const obstaculo = travadoDir === lobo.dir || haParedeAdiante(lobo.dir) || fila;
                querParar = obstaculo || (chegou && !podeAtacar);
                // Diante de obstáculo senta na hora (não fica correndo no lugar); a espera de 0,5 s
                // vale para as demais trocas, principalmente para voltar a correr
                decidir(querParar, obstaculo);
                if (parado) return;          // sentado: nem corre nem ataca
                if (fila) return;            // trocando de sprite, mas já não avança sobre o lobo da frente
            }

            // Condição para engajar no ataque com pulo
            if (podeAtacar && !querParar) {
                lobo.isAttacking = true;
                
                lobo.use(sprite("lobo_atacando"));
                lobo.flipX = lobo.dir < 0;
                lobo.use(scale(0.75));
                lobo.area.shape = caixaLobo(0.75);
                
                lobo.play("ataque");
                lobo.jump(450); 

                // Toca o som de ataque do lobo recém-carregado
                play("som_lobo_ataque", { volume: 0.5 });

                wait(0.2, () => {
                    if (!lobo.exists() || lobo.isDead) return;

                    // Criação da hitbox do ataque
                    add([
                        rect(120, 90), 
                        pos(lobo.pos.x + (lobo.dir * 20), lobo.pos.y - 70), 
                        anchor("center"),
                        area(),
                        opacity(0), 
                        lifespan(0.25),
                        "ataqueInimigo"
                    ]);
                });
                return;
            }
        }

        const velAtual = lobo.isGrounded() ? lobo.speed : lobo.speed * 1.5;
        lobo.move(velAtual * lobo.dir, 0);
        tentouMover = true;
    });

    lobo.onAnimEnd((anim) => {
        if (anim === "ataque" && !lobo.isDead) {
            lobo.isAttacking = false;
            lobo.use(sprite("lobo_correndo"));
            lobo.flipX = lobo.dir < 0;
            lobo.use(scale(ESCALA_CORRENDO));
            lobo.area.shape = caixaLobo(ESCALA_CORRENDO);
            lobo.play("walk");
        }
    });

    return lobo;
}