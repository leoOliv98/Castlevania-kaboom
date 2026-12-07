// database/models/Score.js
// Modelo ORM da tabela "scores"

const { DataTypes } = require('../orm');

function defineScoreModel(orm) {
    return orm.define('Score', 'scores', {
        id: {
            type: DataTypes.SERIAL,
            primaryKey: true,
            autoIncrement: true,
        },
        username: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        status: {
            type: DataTypes.STRING(20),
            allowNull: false,
        },
        tempo_segundos: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        fase: {
            type: DataTypes.STRING(50),
            allowNull: true,
        },
        mortes: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        inimigos_eliminados: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        progresso_percentual: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        progresso_fase: {
            type: DataTypes.INTEGER,
            allowNull: true,
            defaultValue: 0,
        },
        parte_concluida: {
            type: DataTypes.STRING(100),
            allowNull: true,
        },
        criado_em: {
            type: DataTypes.TIMESTAMP,
            defaultValue: 'NOW',
        },
    });
}

module.exports = defineScoreModel;
