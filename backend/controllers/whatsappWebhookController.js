const crypto = require('crypto');
const whatsappQueueService = require('../services/whatsappQueueService');
const logger = require('../utils/logger');

const safeEqual = (left, right) => {
  const a = Buffer.from(String(left || ''));
  const b = Buffer.from(String(right || ''));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

const verifyWebhook = (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  const expectedToken = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;

  if (mode === 'subscribe' && expectedToken && safeEqual(token, expectedToken) && challenge) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
};

const receiveWebhook = async (req, res) => {
  try {
    const appSecret = process.env.WHATSAPP_APP_SECRET;
    const signature = req.get('x-hub-signature-256') || '';
    if (!appSecret || !Buffer.isBuffer(req.body)) return res.sendStatus(401);

    const expected = crypto.createHmac('sha256', appSecret).update(req.body).digest();
    const suppliedHex = signature.replace(/^sha256=/i, '');
    const supplied = /^[a-f0-9]{64}$/i.test(suppliedHex) ? Buffer.from(suppliedHex, 'hex') : Buffer.alloc(0);
    if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) {
      return res.sendStatus(401);
    }

    const payload = JSON.parse(req.body.toString('utf8'));
    await whatsappQueueService.processWebhookPayload(payload);
    return res.sendStatus(200);
  } catch (error) {
    logger.error('WhatsApp webhook processing failed:', error);
    return res.sendStatus(500);
  }
};

module.exports = { verifyWebhook, receiveWebhook };
