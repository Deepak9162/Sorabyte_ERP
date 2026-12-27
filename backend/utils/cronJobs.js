const cron = require('node-cron');
const logger = require('./logger');
const attendanceService = require('../services/attendanceService');
const extendedAbsenceService = require('../services/extendedAbsenceService');
const whatsappQueueService = require('../services/whatsappQueueService');

const startCronJobs = () => {
  // Run every day at 12:00 PM (noon)
  cron.schedule('0 12 * * *', async () => {
    try {
      logger.info('Running cron job: Marking absent teachers...');
      const today = new Date();
      await attendanceService.syncAutoAbsentTeachers(today);
      logger.info('Cron job finished: Auto-absent sync complete.');
    } catch (error) {
      logger.error('Error in cron job (Auto-absent):', error);
    }
  });

  // Reconcile a recent-payment window to recover the rare crash between payment save and outbox enqueue.
  cron.schedule('*/5 * * * *', async () => {
    try {
      const result = await whatsappQueueService.reconcileRecentPayments();
      if (result.queued) logger.info(`WhatsApp payment reconciliation queued ${result.queued} missed job(s).`);
    } catch (error) {
      logger.error('WhatsApp payment reconciliation failed:', error);
    }
  });

  // Process the durable WhatsApp outbox every minute. A disabled/unconfigured integration is a no-op.
  cron.schedule('* * * * *', async () => {
    try {
      const result = await whatsappQueueService.processPendingJobs();
      if (result.processed) logger.info(`WhatsApp outbox processed ${result.processed} job(s).`);
    } catch (error) {
      logger.error('Error processing WhatsApp fee notification outbox:', error);
    }
  });

  // Run every day at 12:30 PM (noon) for Student Extended Absence Notifications
  cron.schedule('30 12 * * *', async () => {
    try {
      logger.info('Running cron job: Evaluating student extended absence alerts...');
      const result = await extendedAbsenceService.evaluateAndTriggerNotifications();
      logger.info(`Cron job finished: Extended absence evaluation complete (${result.processed} students scanned, ${result.notificationsSent} new notifications created).`);
    } catch (error) {
      logger.error('Error in cron job (Extended absence evaluation):', error);
    }
  });
};

module.exports = startCronJobs;
