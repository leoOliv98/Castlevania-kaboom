import { LEVEL_PADRAO, LEVELS } from "../levels.js";
import { rotulo, piscar, fundoTematico, brasas, filete, CORES, FONTE_TITULO, FONTE_TEXTO } from "../ui.js";

// Linha de controles: tecla em destaque + o que ela faz
function linhaControle(x, y, tecla, acao) {
    rotulo(tecla, { x, y, tam: 22, cor: CORES.ouro, ancora: "right" });
    rotulo(acao, { x: x + 14, y, tam: 20, cor: CORES.pergaminho, ancora: "left" });
}

export function cenaMenu() {
    fundoTematico("background_fase2", 0.6);
    brasas(40);

    const cx = center().x;

    // Título
    rotulo("DEVES", { x: cx, y: 120, tam: 88, cor: CORES.ouro, fonte: FONTE_TITULO, sombraPx: 6 });
    filete(cx, 190, 520);
    rotulo("O Despertar do Mago", { x: cx, y: 228, tam: 34, cor: CORES.pergaminho, fonte: FONTE_TEXTO });

    // Chamada para jogar
    const iniciar = rotulo("Pressione ENTER para começar", { x: cx, y: 318, tam: 30, cor: [255, 255, 255] });
    piscar(iniciar, 0.25, 1, 3);

    // Painel de controles
    add([ rect(700, 178), pos(cx, 450), anchor("center"), color(8, 4, 6), opacity(0.72), z(0) ]);
    add([ rect(700, 178), pos(cx, 450), anchor("center"), outline(2, rgb(...CORES.brasa)), opacity(0), z(1) ]);
    rotulo("CONTROLES", { x: cx, y: 383, tam: 22, cor: CORES.brasa, fonte: FONTE_TITULO });

    linhaControle(440, 418, "SETAS", "Mover e pular");
    linhaControle(440, 450, "Z", "Atacar com a espada");
    linhaControle(440, 482, "Z + BAIXO", "Golpe para baixo");
    linhaControle(800, 418, "X", "Bola de fogo");
    linhaControle(800, 450, "A", "Trocar de item");
    linhaControle(800, 482, "S", "Usar o item");
    rotulo("ESC pausa o jogo", { x: cx, y: 508, tam: 16, cor: CORES.cinza });

    // Permite digitar "godmod" já na tela do menu para começar o jogo com imortalidade e asas infinitas
    let bufferGodmodMenu = "";
    let avisoGodmodMenu = null;
    if (window.godmodAtivo) {
        avisoGodmodMenu = rotulo("GODMOD ATIVO (Imortal + Asas Infinitas)", { x: cx, y: 272, tam: 20, cor: CORES.ouro });
    }
    onCharInput((ch) => {
        if (seletorAberto) return;   // com a seleção de fase aberta, as letras não contam para códigos
        bufferGodmodMenu = (bufferGodmodMenu + ch.toLowerCase()).slice(-7);
        if (bufferGodmodMenu.endsWith("abacabb")) {
            bufferGodmodMenu = "";
            abrirSeletorDeFases();
            return;
        }
        if (bufferGodmodMenu.endsWith("godmod") && !window.godmodAtivo) {
            window.godmodAtivo = true;
            if (!avisoGodmodMenu) {
                avisoGodmodMenu = rotulo("GODMOD ATIVO (Imortal + Asas Infinitas)", { x: cx, y: 272, tam: 20, cor: CORES.ouro });
            }
        }
    });

<<<<<<< HEAD
    // ENTER começa pela primeira fase. Para escolher a fase, digite o código "ABACABB" (ver abaixo).
    const comecar = () => { if (!seletorAberto) go("game", { lives: 3, level: LEVEL_PADRAO }); };
=======
    // A fase é sempre a primeira: não há seleção de level
    const comecar = () => go("game", {
        lives: 3,
        level: LEVEL_PADRAO,
        tempo: 0,
        mortes: 0,
        inimigosEliminados: 0,
        conquistasRun: [],
        maiorProgressoRun: 0,
        guardiaoDerrotado: false,
    });
>>>>>>> origin/branch-mailson
    onKeyPress("enter", comecar);
    onKeyPress("space", comecar);

    // ===== SELEÇÃO DE FASE (código "ABACABB") =====
    // Abre uma lista com todas as fases de levels.js. A fase escolhida abre em MODO LIVRE: o tempo não é
    // enviado ao servidor, então não entra nos melhores tempos nem no histórico de partidas.
    let seletorAberto = false;
    function abrirSeletorDeFases() {
        if (seletorAberto) return;
        seletorAberto = true;
        const ids = Object.keys(LEVELS);
        let indice = 0;
        const objs = [];
        const novo = (o) => { objs.push(o); return o; };
        const novoRotulo = (str, op) => { const r = rotulo(str, { z: 220, ...op }); r.todos.forEach(t => objs.push(t)); return r; };

        novo(add([ rect(width(), height()), pos(0, 0), color(0, 0, 0), opacity(0.82), z(200), fixed() ]));
        novo(add([ rect(640, 120 + ids.length * 56), pos(cx, center().y), anchor("center"), color(14, 8, 10), opacity(0.96), z(210) ]));
        novo(add([ rect(640, 120 + ids.length * 56), pos(cx, center().y), anchor("center"), outline(3, rgb(...CORES.ouro)), opacity(0), z(211) ]));
        const topo = center().y - (120 + ids.length * 56) / 2;
        novoRotulo("SELEÇÃO DE FASE", { x: cx, y: topo + 36, tam: 34, cor: CORES.ouro, fonte: FONTE_TITULO });
        novoRotulo("Modo livre: o tempo não é registrado", { x: cx, y: topo + 70, tam: 18, cor: CORES.brasa });

        const itens = ids.map((id, i) => novoRotulo("", { x: cx, y: topo + 112 + i * 56, tam: 28, cor: CORES.pergaminho, ancora: "center" }));
        const dica = novoRotulo("CIMA/BAIXO escolhem   ENTER abre   ESC volta", { x: cx, y: topo + 112 + ids.length * 56 + 6, tam: 16, cor: CORES.cinza });

        function desenhar() {
            ids.forEach((id, i) => {
                const sel = i === indice;
                const r = itens[i];
                const texto = `${sel ? "> " : "  "}${i + 1}. ${LEVELS[id].nome ?? id}${sel ? " <" : "  "}`;
                r.todos.forEach(t => { t.text = texto; });
                r.color = rgb(...(sel ? CORES.ouro : CORES.pergaminho));
            });
        }
        desenhar();

        const fechar = () => { objs.forEach(o => { if (o.exists()) destroy(o); }); controles.forEach(c => c.cancel()); seletorAberto = false; };
        const escolher = (i) => { fechar(); go("game", { lives: 3, level: ids[i], semRegistro: true }); };
        const mover = (d) => { indice = (indice + d + ids.length) % ids.length; desenhar(); play("item_usado", { volume: 0.2 }); };
        const controles = [
            onKeyPress("up", () => mover(-1)),
            onKeyPress("down", () => mover(1)),
            onKeyPress("w", () => mover(-1)),
            onKeyPress("s", () => mover(1)),
            onKeyPress("enter", () => escolher(indice)),
            onKeyPress("space", () => escolher(indice)),
            onKeyPress("escape", fechar),
            onCharInput((ch) => { const n = parseInt(ch, 10); if (n >= 1 && n <= ids.length) escolher(n - 1); }),
        ];
    }
}

function formatarTempo(totalSegundos = 0) {
    const min = Math.floor(totalSegundos / 60);
    const seg = Math.floor(totalSegundos % 60);
    return `${String(min).padStart(2, "0")}:${String(seg).padStart(2, "0")}`;
}

export function cenaMorte(data) {
    fundoTematico(null);
    add([ rect(width(), height()), color(90, 0, 0), opacity(0.28), z(-97) ]);
    brasas(16, [200, 40, 30]);

    const cx = center().x;
    rotulo("VOCÊ MORREU", { x: cx, y: center().y - 110, tam: 76, cor: CORES.sangue, fonte: FONTE_TITULO, sombraPx: 5 });
    filete(cx, center().y - 55, 380, CORES.sangue);
    rotulo(`Vidas restantes: ${data.lives}`, { x: cx, y: center().y - 15, tam: 28, cor: CORES.pergaminho });
    if (data.parteConcluida || data.faseLabel) {
        rotulo(`Onde parou: ${data.parteConcluida || data.faseLabel}`, { x: cx, y: center().y + 22, tam: 20, cor: CORES.pergaminho });
    }
    if (data.progressoFase !== undefined) {
        rotulo(`Progresso da Fase: ${data.progressoFase}%  |  Progresso do Jogo: ${data.progressoJogo ?? 0}%`, { x: cx, y: center().y + 58, tam: 22, cor: [100, 255, 218] });
    }
    if (data.tempo !== undefined) {
<<<<<<< HEAD
        rotulo(data.semRegistro ? `Modo livre: tempo não registrado (${formatarTempo(data.tempo)})` : `Tempo registrado: ${formatarTempo(data.tempo)}`, { x: cx, y: center().y + 75, tam: 24, cor: CORES.ouro });
=======
        rotulo(`Tempo registrado: ${formatarTempo(data.tempo)}`, { x: cx, y: center().y + 94, tam: 22, cor: CORES.ouro });
>>>>>>> origin/branch-mailson
    }
    if (data.lives > 0) {
        const t = rotulo("Levante-se, mago...", { x: cx, y: center().y + 138, tam: 22, cor: CORES.cinza });
        piscar(t, 0.3, 1, 2);
    }

<<<<<<< HEAD
    wait(2, () => {
        // Volta para a MESMA fase em que o jogador morreu
        if (data.lives > 0) go("game", { lives: data.lives, level: data.level, tempo: data.tempo, semRegistro: data.semRegistro });
        else go("gameover", { tempo: data.tempo, semRegistro: data.semRegistro });
=======
    wait(2.8, () => {
        // Volta para a MESMA fase em que o jogador morreu (preservando mortes e progresso da run)
        if (data.lives > 0) {
            go("game", {
                lives: data.lives,
                level: data.level,
                tempo: data.tempo,
                mortes: data.mortes ?? 1,
                inimigosEliminados: data.inimigosEliminados ?? 0,
                conquistasRun: data.conquistasRun ?? [],
                maiorProgressoRun: data.maiorProgressoRun ?? 0,
                guardiaoDerrotado: data.guardiaoDerrotado ?? false,
            });
        } else {
            go("gameover", {
                tempo: data.tempo,
                progressoFase: data.progressoFase,
                progressoJogo: data.progressoJogo,
                faseLabel: data.faseLabel,
                parteConcluida: data.parteConcluida,
            });
        }
>>>>>>> origin/branch-mailson
    });
}

export function cenaVitoria(data = {}) {
    fundoTematico("background_fase2", 0.7);
    brasas(46, CORES.ouro);

    const cx = center().x;
    rotulo("VITÓRIA!", { x: cx, y: 135, tam: 96, cor: CORES.ouro, fonte: FONTE_TITULO, sombraPx: 6 });
    filete(cx, 210, 480);
    rotulo("O Lich foi derrotado e esta terra agora está em paz.", { x: cx, y: 255, tam: 28, cor: [255, 255, 255] });
    if (data.lives !== undefined) {
        rotulo(`Vidas restantes: ${data.lives}`, { x: cx, y: 310, tam: 24, cor: CORES.pergaminho });
    }
    if (data.tempo !== undefined) {
        rotulo(data.semRegistro ? `Modo livre: tempo não registrado (${formatarTempo(data.tempo)})` : `Tempo registrado: ${formatarTempo(data.tempo)}`, { x: cx, y: 355, tam: 28, cor: CORES.ouro });
    }
    rotulo("Obrigado por jogar!", { x: cx, y: 415, tam: 26, cor: CORES.brasa, fonte: FONTE_TITULO });

    const dica = rotulo("Pressione ENTER para voltar ao menu", { x: cx, y: 500, tam: 22, cor: CORES.cinza });
    piscar(dica, 0.3, 1, 3);

    const voltar = () => go("menu");
    onKeyPress("enter", voltar);
    onKeyPress("space", voltar);
    onKeyPress("escape", voltar);
    wait(12, voltar);   // se ninguém apertar nada, volta sozinho
}

export function cenaGameOver(data = {}) {
    fundoTematico(null);
    add([ rect(width(), height()), color(70, 0, 0), opacity(0.3), z(-97) ]);
    brasas(14, [160, 30, 30]);

    const cx = center().x;
    rotulo("GAME OVER", { x: cx, y: center().y - 115, tam: 92, cor: [170, 20, 20], fonte: FONTE_TITULO, sombraPx: 6 });
    filete(cx, center().y - 50, 420, CORES.sangue);
    rotulo("A escuridão venceu desta vez...", { x: cx, y: center().y - 10, tam: 24, cor: CORES.pergaminho });
    if (data.parteConcluida || data.faseLabel) {
        rotulo(`Onde parou: ${data.parteConcluida || data.faseLabel}`, { x: cx, y: center().y + 28, tam: 20, cor: CORES.pergaminho });
    }
    if (data.progressoFase !== undefined) {
        rotulo(`Progresso da Fase: ${data.progressoFase}%  |  Total do Jogo: ${data.progressoJogo ?? 0}%`, { x: cx, y: center().y + 64, tam: 22, cor: [100, 255, 218] });
    }
    if (data.tempo !== undefined) {
<<<<<<< HEAD
        rotulo(data.semRegistro ? `Modo livre: tempo não registrado (${formatarTempo(data.tempo)})` : `Tempo registrado: ${formatarTempo(data.tempo)}`, { x: cx, y: center().y + 75, tam: 24, cor: CORES.ouro });
=======
        rotulo(`Tempo registrado: ${formatarTempo(data.tempo)}`, { x: cx, y: center().y + 100, tam: 22, cor: CORES.ouro });
>>>>>>> origin/branch-mailson
    }

    const dica = rotulo("Pressione ENTER para voltar ao menu", { x: cx, y: center().y + 150, tam: 22, cor: CORES.cinza });
    piscar(dica, 0.3, 1, 4);

    onKeyPress("enter", () => go("menu"));
    onKeyPress("space", () => go("menu"));
    onKeyPress("escape", () => go("menu"));
}
