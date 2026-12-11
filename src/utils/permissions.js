

const config = require("../config");

function isOwner(member) {
    return member?.id === config.owner.userId;
}

function hasRole(member, roleId) {
    if (!member || !roleId) return false;

    if (member.roles?.cache?.has(roleId)) {
        return true;
    }

    if (Array.isArray(member.roles) && member.roles.includes(roleId)) {
        return true;
    }

    return false;
}

function isModerator(member) {
    return isOwner(member) || hasRole(member, config.roles.moderator);
}

function isDealer(member) {
    return isOwner(member) || hasRole(member, config.roles.dealer);
}

function isCustomer(member) {
    return isOwner(member) || hasRole(member, config.roles.customer);
}

module.exports = {
    isOwner,
    isModerator,
    isDealer,
    isCustomer
};
