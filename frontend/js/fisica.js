// fisica.js
// Empurrões que não atravessam paredes.
//
// Por que existe: "player.pos.x += 60" teleporta o objeto 60 px de uma vez. Se há uma parede fina no
// caminho (as bordas do morro têm só 8-16 px), o jogador cai DENTRO dela, e o Kaboom resolve a colisão
// empurrando-o para o lado do centro da parede mais próximo - que pode ser o lado de dentro do morro,
// onde não há mais nada sólido. Aqui o deslocamento é feito em passos curtos, e para antes do sólido.

const PASSO = 3;        // px por passo: menor que qualquer parede (um tile tem 8 px), então nunca "pula" uma
const ESPACAMENTO = 8;  // px entre os pontos de teste ao longo da borda da caixa

// Caixa do objeto no mundo (a partir da área de colisão dele)
function caixaDoMundo(obj) {
    const pts = obj.worldArea().pts;
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
}

// A caixa, deslocada de (dx, dy), encosta em algum sólido ("ground")?
// Há uma folga de 1 px nas laterais/topo e 3 px embaixo: apoiar no chão ou encostar na parede não conta.
function bate(caixa, dx, dy, solidos) {
    const x0 = caixa.x0 + dx + 1, x1 = caixa.x1 + dx - 1;
    const y0 = caixa.y0 + dy + 1, y1 = caixa.y1 + dy - 3;
    if (x1 <= x0 || y1 <= y0) return false;
    const nx = Math.max(1, Math.ceil((x1 - x0) / ESPACAMENTO));
    const ny = Math.max(1, Math.ceil((y1 - y0) / ESPACAMENTO));
    for (let i = 0; i <= nx; i++) {
        for (let j = 0; j <= ny; j++) {
            if (i !== 0 && i !== nx && j !== 0 && j !== ny) continue; // só o contorno
            const p = vec2(x0 + (x1 - x0) * i / nx, y0 + (y1 - y0) * j / ny);
            if (solidos.some(g => g.hasPoint(p))) return true;
        }
    }
    return false;
}

// Desloca "obj" em (dx, dy), parando antes de entrar num sólido. Primeiro na vertical, depois na horizontal.
// Devolve o quanto realmente andou.
export function deslocarSemAtravessar(obj, dx, dy = 0) {
    let caixa;
    try { caixa = caixaDoMundo(obj); } catch (e) { obj.pos.x += dx; obj.pos.y += dy; return { x: dx, y: dy }; }
    const solidos = get("ground");
    let andouX = 0, andouY = 0;

    let resto = dy;
    while (Math.abs(resto) > 0.01) {
        const passo = Math.sign(resto) * Math.min(PASSO, Math.abs(resto));
        if (bate(caixa, andouX, andouY + passo, solidos)) break;
        andouY += passo; resto -= passo;
    }
    resto = dx;
    while (Math.abs(resto) > 0.01) {
        const passo = Math.sign(resto) * Math.min(PASSO, Math.abs(resto));
        if (bate(caixa, andouX + passo, andouY, solidos)) break;
        andouX += passo; resto -= passo;
    }
    obj.pos.x += andouX;
    obj.pos.y += andouY;
    return { x: andouX, y: andouY };
}
