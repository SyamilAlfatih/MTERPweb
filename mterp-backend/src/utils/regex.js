/**
 * Escapes special regular expression metacharacters in a user-supplied string
 * to prevent ReDoS and SyntaxError exceptions when constructing MongoDB $regex / RegExp queries.
 *
 * @param {string} str
 * @returns {string}
 */
function escapeRegex(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { escapeRegex };
