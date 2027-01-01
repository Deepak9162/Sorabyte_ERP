const cron = require('node-cron');
const logger = require('./logger');
const attendanceService = require('../services/attendanceService');
const extendedAbsenceService = require('../services/extendedAbsenceService');
const whatsappQueueService = require('../services/whatsappQueueService');
const homeworkCleanupService = require('../services/homeworkCleanupService');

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

  // Run daily at 1:00 AM to auto-delete Homework older than 7 days (DB + attachment files)
  cron.schedule('0 1 * * *', async () => {
    try {
      logger.info('Running cron job: Purging homework older than 7 days...');
      const result = await homeworkCleanupService.purgeExpiredHomework();
      logger.info(`Cron job finished: Purged ${result.deletedCount} expired homework record(s) and ${result.filesDeleted} attachment file(s).`);
    } catch (error) {
      logger.error('Error in cron job (Homework cleanup):', error);
    }
  });

  // Run once shortly after server startup to keep DB clean even if server slept past 1:00 AM
  setTimeout(async () => {
    try {
      const result = await homeworkCleanupService.purgeExpiredHomework();
      if (result.deletedCount > 0) {
        logger.info(`Startup homework cleanup: Purged ${result.deletedCount} expired record(s) and ${result.filesDeleted} attachment file(s).`);
      }
    } catch (error) {
      logger.error('Error in startup homework cleanup:', error);
    }
  }, 10000);
};

module.exports = startCronJobs;
