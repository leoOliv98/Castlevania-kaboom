// database/models/UserAchievement.js
// Modelo ORM da tabela "user_achievements" (troféus conquistados por usuário)

const { DataTypes } = require('../orm');

function defineUserAchievementModel(orm) {
    return orm.define('UserAchievement', 'user_achievements', {
        id: {
            type: DataTypes.SERIAL,
            primaryKey: true,
            autoIncrement: true,
        },
        user_id: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        username: {
            type: DataTypes.STRING(50),
            allowNull: false,
        },
        achievement_key: {
            type: DataTypes.STRING(60),
            allowNull: false,
        },
        tier: {
            type: DataTypes.STRING(20),
            allowNull: false,
        },
        unlocked_at: {
            type: DataTypes.TIMESTAMP,
            defaultValue: 'NOW',
        },
    });
}

module.exports = defineUserAchievementModel;
