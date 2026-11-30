/**
 * Query args — translate the `query <verb> [args]` form into native argv.
 *
 * Workflows and agents address engine commands as dotted verbs
 * (`query init.plan-phase 3`, `query config-get workflow.research`). The router
 * in zerovity-tools.cjs takes a command plus a subcommand (`init plan-phase 3`),
 * so both spellings are normalized here and share one router.
 */

/**
 * @param {string[]} args - argv after global flags, starting with `query`
 * @returns {string[]} native argv; unchanged when args[0] is not `query`
 * @throws {Error} when `query` is given without a verb
 */
function normalizeQueryArgs(args) {
  if (!Array.isArray(args) || args[0] !== 'query') return args;
  if (!args[1] || args[1].startsWith('--')) {
    throw new Error('Usage: zerovity-tools query <verb> [args]  (e.g. query init.plan-phase 3)');
  }

  // Only the verb is split: dots in later arguments (config keys, file names) are data.
  const out = [...args[1].split('.').filter(Boolean), ...args.slice(2)];

  // In the query form a commit is `commit "<message>" <file>...`: the first
  // positional is the message and the rest are paths. The native form joins
  // every positional into the message and takes paths after --files.
  if (out[0] === 'commit' && !out.includes('--files')) {
    const rest = out.slice(1);
    const positional = rest.filter(a => !a.startsWith('--'));
    if (positional.length > 1) {
      const flags = rest.filter(a => a.startsWith('--'));
      return ['commit', positional[0], ...flags, '--files', ...positional.slice(1)];
    }
  }

  return out;
}

module.exports = { normalizeQueryArgs };
