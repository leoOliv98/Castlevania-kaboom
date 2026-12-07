import { BALANCEAMENTO } from "../balanceamento.js";

// Fase 2 (vida <= 50%): a cabeça se solta e voa; só ela leva dano. O corpo ataca mais rápido e solta 3 raios.
const FASE2 = {
    fracaoVida: 0.5,
    intervaloAtaqueFase1: 3,
    intervaloAtaqueFase2: 1.6,
    raios: { quantidade: 3, espacamento: 110 },   // px entre um raio e outro (o do meio cai no jogador)
    cabeca: {
        escala: 0.4,
        hitbox: { largura: 35, altura: 40 },      // em px da arte (a escala é aplicada por cima)
        tempoErratico: 2.0,                       // segundos voando solta antes de investir
        avisoInvestida: 0.25,                     // no fim do tempo errático ela desacelera e fica vermelha
        velocidadeErratica: 380,
        velocidadeInvestida: 520,
        duracaoMaxInvestida: 0.9,
        distanciaMinCorpo: 170,                   // abaixo disso o corpo "repele" a cabeça
        ladoOpostoMin: 110, ladoOpostoMax: 290,   // distância horizontal do jogador, do lado oposto ao corpo
        dano: 40,
    },
};
export { FASE2 };

export function criarLich(spawnX, spawnY) {
    const lich = add([
        sprite("lich", { anim: "walk" }),
        pos(spawnX, spawnY),
        area({ width: 40, height: 70, offset: vec2(0, 5) }),
        body({ gravityScale: 0 }),
        scale(0.4),
        anchor("center"),
        "boss",
        { 
            speed: 50, 
            tempoAtaque: 0,
            tempoRisada: 0, // NOVO: Controla o intervalo para as risadas
            hp: BALANCEAMENTO.vida.lich,
            maxHp: BALANCEAMENTO.vida.lich,
            isDead: false,
            isAttacking: false,
            fase: 1,
            cabeca: null
        }
    ]);

    const spriteIdle = () => (lich.fase === 2 ? "lich_sem_cabeca" : "lich");
    const spriteAtaque = () => (lich.fase === 2 ? "lich_sem_cabeca_ataque" : "lich_ataque");
    const escalaIdle = () => 0.4;
    const escalaAtaque = () => (lich.fase === 2 ? 0.44 : 0.6);

    lich.onUpdate(() => {
        if (lich.isDead) return;

        // --- SISTEMA DE RISADAS ALEATÓRIAS A CADA ALGUNS SEGUNDOS ---
        if (!lich.paused) {
            lich.tempoRisada += dt();
            // Sorteia um intervalo entre 6 e 12 segundos para a risada
            if (!lich.intervaloRisadaAlvo) {
                lich.intervaloRisadaAlvo = rand(6, 12);
            }

            if (lich.tempoRisada >= lich.intervaloRisadaAlvo) {
                lich.tempoRisada = 0;
                lich.intervaloRisadaAlvo = rand(6, 12); // Reseta para o próximo ciclo

                const faixasRisada = ["risada_lich_1", "risada_lich_2", "risada_lich_3"];
                const risadaEscolhida = faixasRisada[Math.floor(Math.random() * faixasRisada.length)];
                play(risadaEscolhida, { volume: 0.6 });
            }
        }

        const player = get("player")[0];
        if (!player) return;

        if (lich.fase === 1 && lich.hp <= lich.maxHp * FASE2.fracaoVida) entrarFase2();

        const dirX = player.pos.x > lich.pos.x ? 1 : -1;
        lich.flipX = dirX < 0;

        if (!lich.isAttacking) {
            lich.pos.x += dirX * lich.speed * dt();
            
            const flutuacaoY = Math.sin(time() * 3) * 30;
            const targetY = player.pos.y - 80 + flutuacaoY;
            lich.pos.y += (targetY - lich.pos.y) * 2 * dt();
        }

        // Sistema de Ataque Misto (Projétil ou Raio)
        lich.tempoAtaque += dt();
        const intervalo = lich.fase === 2 ? FASE2.intervaloAtaqueFase2 : FASE2.intervaloAtaqueFase1;
        if (lich.tempoAtaque >= intervalo && !lich.isAttacking) {
            lich.tempoAtaque = 0;
            
            const distanciaX = Math.abs(player.pos.x - lich.pos.x);

            if (distanciaX < 250) {
                iniciarAtaqueRaio(player.pos.x, player.pos.y);
            } else {
                iniciarAtaque(dirX);
            }
        }
    });

    function iniciarAtaque(direcao) {
        lich.isAttacking = true;
        lich.use(sprite(spriteAtaque()));
        lich.play("ataque");
        lich.scale = vec2(escalaAtaque());
        lich.flipX = (direcao < 0);

        const direcaoAtaque = direcao;
        wait(0.2, () => {
            if (lich.exists() && !lich.isDead) {
                atirarProjetil(lich.pos, direcaoAtaque);
            }
        });
    }

    // Calcula por onde o raio cai sobre a coluna x. Ele vem do ALTO da tela e para no primeiro bloco que encontra,
    // então o jogador pode se proteger embaixo de uma plataforma (o raio bate em cima dela). Se não houver nada acima
    // dele, o raio vai até o chão. Usa hasPoint() (como o guardião): funciona com blocos de qualquer largura e rampas.
    function calcularRaio(x, y) {
        const solos = get("ground");
        const solido = (py) => solos.some(s => s.hasPoint(vec2(x, py)));
        const topo = y - 450;     // um pouco acima da borda de cima da tela (a tela tem 600 px de altura)

        // O alto da tela já está dentro da rocha (teto grosso): o raio bate na parte de baixo dela, e o jogador fica protegido
        if (solido(topo)) {
            let py = topo;
            while (solido(py) && py < y + 1400) py += 4;
            return { origemY: py - 60, limiteY: py };
        }
        for (let py = topo; py < y + 1400; py += 4) {
            if (solido(py)) return { origemY: topo, limiteY: py };   // primeiro bloco: plataforma, teto ou chão
        }
        return { origemY: topo, limiteY: y + 600 };
    }

    function iniciarAtaqueRaio(alvoX, alvoY) {
        lich.isAttacking = true;
        lich.use(sprite(spriteAtaque()));
        lich.play("ataque");
        lich.scale = vec2(escalaAtaque());
        lich.flipX = (alvoX < lich.pos.x);

        let tempoEsperaDisparo = 0.2;

        const controleDisparo = onUpdate(() => {
            if (lich.paused) return; 
            
            tempoEsperaDisparo -= dt();
            if (tempoEsperaDisparo <= 0) {
                controleDisparo.cancel();
                if (lich.exists() && !lich.isDead) {
                    if (lich.fase === 2) {
                        // três raios lado a lado; o do meio cai onde o jogador estava, então ele precisa ir para uma brecha
                        const { quantidade, espacamento } = FASE2.raios;
                        for (let i = 0; i < quantidade; i++) {
                            const dx = (i - (quantidade - 1) / 2) * espacamento;
                            criarAvisoRaio(alvoX + dx, alvoY, i === 0);
                        }
                    } else {
                        criarAvisoRaio(alvoX, alvoY, true);
                    }
                }
            }
        });
    }

    function criarAvisoRaio(alvoX, alvoY, tocarSom = true) {
        // O raio cai do alto e bate no primeiro bloco da coluna (ver calcularRaio)
        const { origemY, limiteY } = calcularRaio(alvoX, alvoY);

        // --- TOCA O SOM DE CARREGAMENTO DO RAIO (FEIXE) QUANDO O AVISO APARECE ---
        if (tocarSom) play("som_carregando_raio", { 
            volume: 0.7, 
            speed: 2 // <--- Ajuste este valor para controlar a velocidade do áudio
        });

        const aviso = add([
            rect(30, limiteY - origemY),
            pos(alvoX, origemY),
            color(0, 200, 255),
            opacity(0.3),
            "avisoRaio",
            { tempoVida: 0.5 } 
        ]);

        const controleAviso = aviso.onUpdate(() => {
            if (aviso.paused) return;

            aviso.tempoVida -= dt();
            if (aviso.tempoVida <= 0) {
                controleAviso.cancel();
                if (aviso.exists()) destroy(aviso);
                invocarRaioFisico(alvoX, origemY, limiteY, tocarSom);
            }
        });
    }

    function invocarRaioFisico(alvoX, origemRaioY, limiteY, tocarSom = true) {
        // --- TOCA O SOM DE IMPACTO QUANDO O RAIO BATE NO CHÃO ---
        if (tocarSom) play("som_batida_raio", { volume: 0.8 });

        const alturaDoRaio = limiteY - origemRaioY;
        const larguraRaio = 20;

        const raio = add([
            rect(larguraRaio, alturaDoRaio), 
            pos(alvoX, origemRaioY),
            color(0, 200, 255),     
            area(),                 
            "raioLich",             
            opacity(1),
            { tempoVida: 0.3 }
        ]);

        const controleRaio = raio.onUpdate(() => {
            if (raio.paused) return;

            raio.tempoVida -= dt();
            
            if (raio.tempoVida <= 0.1) {
                raio.opacity = Math.max(0, raio.tempoVida / 0.1);
            }

            if (raio.tempoVida <= 0) {
                controleRaio.cancel();
                if (raio.exists()) destroy(raio);
            }
        });

        criarExplosaoAzul(vec2(alvoX + (larguraRaio / 2), limiteY));
    }

    lich.onAnimEnd((anim) => {
        if (anim === "ataque" && !lich.isDead) {
            lich.use(sprite(spriteIdle()));
            lich.play("walk"); 
            lich.scale = vec2(escalaIdle());
            lich.isAttacking = false;
        }
    });

    function posicaoOrigemProj(lichPos, direcao) {
        return vec2(lichPos.x + (direcao * 30), lichPos.y);
    }

    function atirarProjetil(posicaoLich, direcao) {
        // Toca a risada em loop e armazena na constante somRisada
        const somRisada = play("risada_projetil_lich", { 
            volume: 2, 
            loop: true 
        });

        const proj = add([
            sprite("projetil-lich", { anim: "voo" }),
            pos(posicaoOrigemProj(posicaoLich, direcao)),
            area({ width: 30, height: 15 }),
            anchor("center"),
            scale(0.2),
            "projetilLich",
            { 
                dir: direcao, 
                velocidade: 250,
                tempoVida: 4,
                somLoop: somRisada // Guarda a referência do som no objeto do projétil
            }
        ]);

        proj.flipX = (direcao < 0);

        proj.onUpdate(() => {
            proj.pos.x += proj.dir * proj.velocidade * dt();
            proj.tempoVida -= dt();
            
            if (proj.tempoVida <= 0) {
                if (proj.somLoop) proj.somLoop.paused = true;
                if (proj.exists()) destroy(proj);
            }
        });

        proj.destruirComExplosao = () => {
            if (proj.somLoop) proj.somLoop.paused = true;
            play("projetil_lich_explodindo", { volume: 0.8 });
            criarExplosaoVerde(proj.pos);
            destroy(proj);
        };
    }
    // ---------- FASE 2 ----------
    function entrarFase2() {
        lich.fase = 2;
        lich.tempoAtaque = 0;
        // corta um ataque em andamento: o corpo volta ao visual sem cabeça
        lich.isAttacking = false;
        lich.use(sprite(spriteIdle()));
        lich.play("walk");
        lich.scale = vec2(escalaIdle());
        play("risada_lich_" + (1 + Math.floor(Math.random() * 3)), { volume: 0.8 });
        criarExplosaoVerde(vec2(lich.pos.x, lich.pos.y - 20));
        lich.cabeca = criarCabeca();
    }

    function criarCabeca() {
        const C = FASE2.cabeca;
        const cabeca = add([
            sprite("cabeca_lich", { anim: "gira" }),
            pos(lich.pos.x, lich.pos.y - 22),
            anchor("center"),
            area({ width: C.hitbox.largura, height: C.hitbox.altura }),
            scale(C.escala),
            color(255, 255, 255),
            opacity(1),
            z(3),
            "cabecaLich",
            { investindo: false, imune: 0, corpo: lich }
        ]);

        let estado = "errar";            // "errar" -> (aviso) -> "investir" -> "errar"...
        let tEstado = 0;
        let tAlvo = 0;
        let alvo = vec2(cabeca.pos.x, cabeca.pos.y);
        let vx = 0, vy = rand(-150, 0);
        let dirInv = vec2(1, 0), alcanceInv = 0, andadoInv = 0;

        const solido = (x, y) => get("ground").some(g => g.hasPoint(vec2(x, y)));

        function escolherAlvo(player) {
            // fica do lado do jogador oposto ao corpo (corpo à direita -> cabeça à esquerda)
            let lado = lich.pos.x > player.pos.x ? -1 : 1;
            if (Math.abs(lich.pos.x - player.pos.x) < 30) lado = Math.random() < 0.5 ? -1 : 1;
            alvo = vec2(
                player.pos.x + lado * rand(C.ladoOpostoMin, C.ladoOpostoMax) + rand(-40, 40),
                player.pos.y + rand(-210, -10)
            );
        }

        function mover(dx, dy) {
            // anda por eixo e não entra na rocha; devolve true se bateu
            let bateu = false;
            const nx = cabeca.pos.x + dx;
            if (solido(nx, cabeca.pos.y)) bateu = true; else cabeca.pos.x = nx;
            const ny = cabeca.pos.y + dy;
            if (solido(cabeca.pos.x, ny)) bateu = true; else cabeca.pos.y = ny;
            return bateu;
        }

        cabeca.onUpdate(() => {
            if (lich.isDead || !lich.exists()) { destroy(cabeca); return; }
            const player = get("player")[0];
            if (!player) return;
            const d = dt();
            tEstado += d;
            if (cabeca.imune > 0) cabeca.imune -= d;

            if (estado === "errar") {
                cabeca.investindo = false;
                tAlvo -= d;
                if (tAlvo <= 0) { tAlvo = rand(0.22, 0.4); escolherAlvo(player); }

                const aviso = tEstado >= C.tempoErratico - C.avisoInvestida;
                const vel = C.velocidadeErratica * (aviso ? 0.15 : 1);
                let ax = alvo.x - cabeca.pos.x, ay = alvo.y - cabeca.pos.y;
                const len = Math.hypot(ax, ay) || 1;
                ax = ax / len * vel + Math.sin(time() * 13) * 90;      // tremida para parecer errática
                ay = ay / len * vel + Math.cos(time() * 11) * 90;

                // o corpo afasta a cabeça
                const cx = cabeca.pos.x - lich.pos.x, cy = cabeca.pos.y - lich.pos.y;
                const dc = Math.hypot(cx, cy) || 1;
                if (dc < C.distanciaMinCorpo) {
                    const f = (1 - dc / C.distanciaMinCorpo) * 700;
                    ax += cx / dc * f; ay += cy / dc * f;
                }

                const k = Math.min(1, 9 * d);
                vx += (ax - vx) * k; vy += (ay - vy) * k;
                if (mover(vx * d, vy * d)) { vx *= -0.5; vy *= -0.5; tAlvo = 0; }

                // avisa a investida: fica avermelhada
                if (aviso) { const piscar = Math.floor(time() * 20) % 2 === 0; cabeca.color = rgb(255, piscar ? 90 : 160, piscar ? 90 : 160); }
                else cabeca.color = rgb(255, 255, 255);

                if (tEstado >= C.tempoErratico) {
                    estado = "investir"; tEstado = 0; andadoInv = 0;
                    const ax2 = player.pos.x - cabeca.pos.x, ay2 = player.pos.y - cabeca.pos.y;
                    const l2 = Math.hypot(ax2, ay2) || 1;
                    dirInv = vec2(ax2 / l2, ay2 / l2);
                    alcanceInv = l2 + 90;                  // passa um pouco do ponto onde o jogador estava
                    cabeca.investindo = true;
                    cabeca.color = rgb(255, 110, 110);
                }
            } else {
                const passo = C.velocidadeInvestida * d;
                const bateu = mover(dirInv.x * passo, dirInv.y * passo);
                andadoInv += passo;
                if (bateu || andadoInv >= alcanceInv || tEstado >= C.duracaoMaxInvestida) {
                    estado = "errar"; tEstado = 0; tAlvo = 0;
                    cabeca.investindo = false;
                    cabeca.color = rgb(255, 255, 255);
                    vx = dirInv.x * 120; vy = dirInv.y * 120;
                }
            }
        });

        return cabeca;
    }

    return lich;
}

export function criarExplosaoVerde(posicao) {
    add([
        sprite("explosao_lich", { anim: "explodir" }),
        pos(posicao),
        anchor("center"),
        scale(0.3), 
        lifespan(0.4) 
    ]);
}

export function criarExplosaoAzul(posicao) {
    add([
        sprite("explosao_azul", { anim: "explodir" }),
        pos(posicao),
        anchor("center"),
        scale(0.3), 
        lifespan(0.4) 
    ]);
}