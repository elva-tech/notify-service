const portalAuth = require('../services/portalAuth.service');

function extractPortalToken(req) {
  const header = req.get('x-portal-session');
  if (typeof header === 'string' && header.trim()) {
    return header.trim();
  }
  const auth = req.get('authorization');
  if (typeof auth === 'string' && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  return null;
}

async function requirePortalSession(req, res, next) {
  const token = extractPortalToken(req);
  if (!token) {
    return res.status(401).json({
      success: false,
      error: 'unauthorized',
      message: 'Portal session is required',
      requestId: req.requestId,
    });
  }

  try {
    const email = await portalAuth.resolvePortalSessionEmail(token);
    if (!email) {
      return res.status(401).json({
        success: false,
        error: 'session_expired',
        message: 'Portal session is invalid or expired',
        requestId: req.requestId,
      });
    }
    req.portalEmail = email;
    req.portalSessionToken = token;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = {
  requirePortalSession,
  extractPortalToken,
};