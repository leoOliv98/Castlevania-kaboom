// database/models/Friendship.js
// Modelo ORM da tabela "friendships" (solicitações e amizades entre usuários)

const { DataTypes } = require('../orm');

function defineFriendshipModel(orm) {
    return orm.define('Friendship', 'friendships', {
        id: {
            type: DataTypes.SERIAL,
            primaryKey: true,
            autoIncrement: true,
        },
        requester_id: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        addressee_id: {
            type: DataTypes.INTEGER,
            allowNull: false,
        },
        status: {
            type: DataTypes.STRING(20),
            allowNull: false,
            defaultValue: 'PENDENTE',
        },
        created_at: {
            type: DataTypes.TIMESTAMP,
            defaultValue: 'NOW',
        },
        updated_at: {
            type: DataTypes.TIMESTAMP,
            defaultValue: 'NOW',
        },
    });
}

module.exports = defineFriendshipModel;
