const express = require('express');
const adminController = require('../controllers/adminController');
const { protect, authorizeGlobal } = require('../middleware/auth');
const validate = require('../middleware/validate');
const { adminLimiter } = require('../middleware/rateLimiter');
const {
  usersListValidator,
  updateUserValidator,
  roomsListValidator,
  roomIdValidator,
  reportsListValidator,
  resolveReportValidator,
  payoutsListValidator,
  payoutDecisionValidator,
  auditLogsValidator,
} = require('../validators/adminValidators');

const router = express.Router();

router.use(adminLimiter);
router.use(protect, authorizeGlobal('admin'));

router.get('/users', validate(usersListValidator), adminController.getUsers);
router.patch('/users/:id', validate(updateUserValidator), adminController.updateUser);
router.get('/rooms', validate(roomsListValidator), adminController.getRooms);
router.delete('/rooms/:id', validate(roomIdValidator), adminController.closeRoom);
router.get('/stats', adminController.getStats);
router.get('/reports', validate(reportsListValidator), adminController.getReports);
router.patch('/reports/:id', validate(resolveReportValidator), adminController.resolveReport);
router.get('/payouts', validate(payoutsListValidator), adminController.getPayouts);
router.patch('/payouts/:id', validate(payoutDecisionValidator), adminController.decidePayout);
router.get('/audit-logs', validate(auditLogsValidator), adminController.getAuditLogs);

module.exports = router;
