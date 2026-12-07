// database/achievementsCatalog.js
// Catálogo oficial de troféus (Nível Prata, Nível Ouro e Mais Raro)
// Regra:
//   - Prata, Ouro (exceto "Imortal de DEVES") e Mais Raro podem ser conquistados mesmo morrendo,
//     desde que o jogador não dê Game Over (Game Over reinicia o avanço da partida).
//   - "Imortal de DEVES" (ouro_zerar_sem_morrer) exige zerar o jogo sem morrer nenhuma vez (mortes === 0).
//   - "Lenda do Top 5" e "Soberano de DEVES (Top 1)" são conquistas fixas: mantidas mesmo se perder a posição.

const ACHIEVEMENTS_CATALOG = [
    // NÍVEL PRATA
    {
        key: 'prata_fase1_3min',
        title: 'Velocista da Floresta',
        description: 'Terminar a primeira fase em até 3 minutos (sem dar Game Over).',
        tier: 'PRATA',
        requireZeroDeaths: false,
    },
    {
        key: 'prata_20_inimigos',
        title: 'Caçador das Sombras',
        description: 'Eliminar 20 inimigos em uma partida (sem dar Game Over).',
        tier: 'PRATA',
        requireZeroDeaths: false,
    },
    {
        key: 'prata_primeiro_boss',
        title: 'Algoz do Guardião',
        description: 'Derrotar o primeiro boss (Guardião Mascarado) sem dar Game Over.',
        tier: 'PRATA',
        requireZeroDeaths: false,
    },
    {
        key: 'prata_zerar_jogo',
        title: 'Mago Vitorioso',
        description: 'Zerar o jogo pela primeira vez (sem dar Game Over).',
        tier: 'PRATA',
        requireZeroDeaths: false,
    },

    // NÍVEL OURO
    {
        key: 'ouro_zerar_sem_morrer',
        title: 'Imortal de DEVES',
        description: 'Zerar o jogo inteiro sem morrer nenhuma vez.',
        tier: 'OURO',
        requireZeroDeaths: true,
    },
    {
        key: 'ouro_100_inimigos',
        title: 'Exterminador Lendário',
        description: 'Eliminar 40 inimigos em uma partida (sem dar Game Over).',
        tier: 'OURO',
        requireZeroDeaths: false,
    },
    {
        key: 'ouro_fase1_1min',
        title: 'Relâmpago da Floresta',
        description: 'Zerar a primeira fase em menos de 1 minuto (sem dar Game Over).',
        tier: 'OURO',
        requireZeroDeaths: false,
    },
    {
        key: 'ouro_zerar_3min',
        title: 'Mago Relâmpago',
        description: 'Zerar o jogo inteiro em menos de 3 minutos (sem dar Game Over).',
        tier: 'OURO',
        requireZeroDeaths: false,
    },
    {
        key: 'ouro_top5_global',
        title: 'Lenda do Top 5',
        description: 'Entrar no Top 5 Global ao zerar o jogo. Conquista fixa mesmo se perder a posição.',
        tier: 'OURO',
        requireZeroDeaths: false,
    },

    // NÍVEL MAIS RARO
    {
        key: 'rara_top1_global',
        title: 'Soberano de DEVES (Top 1)',
        description: 'Alcançar o 1º lugar no Top 5 Global ao zerar o jogo. Conquista mais rara e fixa!',
        tier: 'RARA',
        requireZeroDeaths: false,
    },
];

const ACHIEVEMENTS_MAP = new Map(ACHIEVEMENTS_CATALOG.map(a => [a.key, a]));

module.exports = {
    ACHIEVEMENTS_CATALOG,
    ACHIEVEMENTS_MAP,
};
