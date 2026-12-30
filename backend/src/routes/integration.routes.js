const { Router } = require('express');
const integrationController = require('../controllers/integration.controller');
const credentialLifecycleController = require('../controllers/credentialLifecycle.controller');
const brandAdminController = require('../controllers/brandAdmin.controller');
const portalController = require('../controllers/portal.controller');
const { requireOpsAdmin } = require('../middleware/requireOpsAdmin');
const { requirePortalSession } = require('../middleware/requirePortalSession');
const portalAuthRateLimiter = require('../middleware/portalAuthRateLimiter');

const router = Router();

router.get('/integrations/catalog', integrationController.getCatalog);
router.post('/integrations/requests', integrationController.submitRequest);
router.get('/integrations/requests/:requestId', integrationController.getPublicRequestStatus);

router.post('/integrations/portal/send-code', portalAuthRateLimiter, portalController.sendPortalCode);
router.post('/integrations/portal/verify-code', portalAuthRateLimiter, portalController.verifyPortalCode);
router.get('/integrations/portal/catalog', portalController.getPortalCatalog);
router.post('/integrations/portal/logout', requirePortalSession, portalController.logoutPortal);
router.get('/integrations/portal/me/requests', requirePortalSession, portalController.listMyRequests);
router.get('/integrations/portal/me/brands', requirePortalSession, portalController.listMyBrands);
router.post('/integrations/portal/amendments', requirePortalSession, portalController.submitAmendment);

router.get('/integrations/admin/session', requireOpsAdmin, integrationController.verifyAdminSession);
router.get('/integrations/admin/requests', requireOpsAdmin, integrationController.listRequestsAdmin);
router.get('/integrations/admin/requests/:requestId', requireOpsAdmin, integrationController.getRequestAdmin);
router.post('/integrations/admin/requests/:requestId/approve', requireOpsAdmin, integrationController.approveRequestAdmin);
router.post('/integrations/admin/requests/:requestId/reject', requireOpsAdmin, integrationController.rejectRequestAdmin);

router.get(
  '/integrations/admin/applications',
  requireOpsAdmin,
  credentialLifecycleController.listApplications,
);
router.post(
  '/integrations/admin/credentials/:appId/renew',
  requireOpsAdmin,
  credentialLifecycleController.renewCredential,
);

router.get(
  '/integrations/admin/brands/:brandId',
  requireOpsAdmin,
  brandAdminController.getBrandSummary,
);
router.post(
  '/integrations/admin/brands/:brandId/status',
  requireOpsAdmin,
  brandAdminController.setBrandStatus,
);
router.get(
  '/integrations/admin/brands/:brandId/purge-preview',
  requireOpsAdmin,
  brandAdminController.previewPurge,
);
router.post(
  '/integrations/admin/brands/:brandId/purge',
  requireOpsAdmin,
  brandAdminController.purgeBrand,
);
router.post(
  '/integrations/admin/brands/:brandId/import-legacy',
  requireOpsAdmin,
  brandAdminController.importLegacyBrand,
);

module.exports = router;
