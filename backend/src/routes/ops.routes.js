const { Router } = require('express');
const opsController = require('../controllers/ops.controller');
const opsNotifyController = require('../controllers/opsNotify.controller');
const credentialLifecycleController = require('../controllers/credentialLifecycle.controller');
const communicationReportsController = require('../controllers/communicationReports.controller');
const tenantPurgeController = require('../controllers/tenantPurge.controller');
const { requireOpsAdmin } = require('../middleware/requireOpsAdmin');

const router = Router();

router.get('/ops/logs', requireOpsAdmin, opsController.getLogs);
router.get('/ops/businesses', requireOpsAdmin, opsController.getBusinesses);

router.get('/ops/tenants/:brandId/purge-preview', requireOpsAdmin, tenantPurgeController.getTenantPurgePreview);
router.post('/ops/tenants/:brandId/purge', requireOpsAdmin, tenantPurgeController.postTenantPurge);

router.get('/ops/notify/summary', requireOpsAdmin, opsNotifyController.getSummary);
router.get('/ops/notify/failures', requireOpsAdmin, opsNotifyController.getFailures);
router.get('/ops/notify/alerts', requireOpsAdmin, opsNotifyController.getAlerts);
router.get('/ops/notify/reports/daily', requireOpsAdmin, opsNotifyController.getDailyReports);

router.get(
  '/ops/communication-reports/overview',
  requireOpsAdmin,
  communicationReportsController.getOverview,
);
router.get(
  '/ops/communication-reports/accounts',
  requireOpsAdmin,
  communicationReportsController.getAccounts,
);
router.get(
  '/ops/communication-reports/calendar',
  requireOpsAdmin,
  communicationReportsController.getCalendar,
);
router.get(
  '/ops/communication-reports/transactions',
  requireOpsAdmin,
  communicationReportsController.listTransactions,
);
router.get(
  '/ops/communication-reports/transactions/:id',
  requireOpsAdmin,
  communicationReportsController.getTransaction,
);
router.get(
  '/ops/communication-reports/export',
  requireOpsAdmin,
  communicationReportsController.exportReport,
);
router.get(
  '/ops/communication-reports/export.csv',
  requireOpsAdmin,
  communicationReportsController.exportReport,
);
router.post(
  '/ops/communication-reports/share-email',
  requireOpsAdmin,
  communicationReportsController.shareReportByEmail,
);

router.post(
  '/ops/credentials/:credentialId/suspend',
  requireOpsAdmin,
  credentialLifecycleController.suspendCredential,
);
router.post(
  '/ops/credentials/:credentialId/revoke',
  requireOpsAdmin,
  credentialLifecycleController.revokeCredential,
);
router.post(
  '/ops/applications/:applicationId/status',
  requireOpsAdmin,
  credentialLifecycleController.setApplicationStatus,
);
router.get(
  '/ops/applications',
  requireOpsAdmin,
  credentialLifecycleController.listApplications,
);

module.exports = router;
