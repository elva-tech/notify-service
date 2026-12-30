const rateLimit = require('express-rate-limit');

/** Limits portal OTP email abuse (send-code / verify-code). */
const portalAuthRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 5,
  keyGenerator: (req) => `portal-auth:${req.ip}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      success: false,
      error: 'rate_limited',
      message: 'Too many portal sign-in attempts. Please try again in a minute.',
      requestId: req.requestId,
    });
  },
});

module.exports = portalAuthRateLimiter;