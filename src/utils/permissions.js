
const config = require("../config");

function isModerator(member) {
    if (!member) return false;

    return member.roles.cache.has(
        config.roles.moderator
    );
}

function isDealer(member) {
    if (!member) return false;

    return member.roles.cache.has(
        config.roles.dealer
    );
}

module.exports = {
    isModerator,
    isDealer
};
