'use strict';

/**
 * Installer-side access to the model routing module. The implementation lives in
 * the runtime lib (templates/hooks/zerovity/lib/models.cjs) so the installer, the
 * /zerovity:models command and orchestrators all share one set of rules.
 */
module.exports = require('../templates/hooks/zerovity/lib/models.cjs');
