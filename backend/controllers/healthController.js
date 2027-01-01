/**
 * Health Check Controller
 *
 * Returns minimal public liveness status without disclosing
 * environment names, uptime, or internal infrastructure state.
 */

const { successResponse } = require('../utils/apiResponse');

const getHealth = (req, res) => {
  return successResponse(
    res,
    {
      status: 'OK',
      timestamp: new Date().toISOString(),
    },
    'Server is healthy'
  );
};

module.exports = { getHealth };
