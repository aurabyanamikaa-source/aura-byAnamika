const Order = require('../models/Order');
const delhiveryConfig = require('../config/delhivery');
const delhiveryService = require('../services/delhiveryService');

// @desc   Receive real-time shipment status push from Delhivery (Scan Push webhook)
// @route  POST /api/delhivery/webhook
// @access Public (protected by a shared token, if configured)
const delhiveryWebhook = async (req, res) => {
  // Delhivery's webhook setup doesn't use a signature scheme like Razorpay's —
  // instead you register the endpoint URL plus "authorization details" with
  // Delhivery when requesting the webhook. If DELHIVERY_WEBHOOK_TOKEN is set,
  // require it here (as a header) to stop randoms from posting fake statuses.
  if (delhiveryConfig.webhookToken) {
    const provided = req.headers['x-webhook-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    if (provided !== delhiveryConfig.webhookToken) {
      return res.status(401).json({ success: false, message: 'Invalid webhook token' });
    }
  }

  // Response shape varies by push type (Scan Push vs Status Push); be defensive.
  const body = req.body || {};
  const shipment = body.Shipment || body.shipment || body;
  const awb = shipment.AWB || shipment.Waybill || shipment.waybill || body.AWB;
  const statusBlock = shipment.Status || shipment.status || body.Status;
  const status = statusBlock?.Status || statusBlock?.status;
  const statusType = statusBlock?.StatusType || statusBlock?.statusType;
  const instructions = statusBlock?.Instructions || statusBlock?.instructions || '';

  // Always 200 back so Delhivery doesn't retry-storm us over data we can't use.
  if (!awb || !status) return res.status(200).json({ received: true });

  const order = await Order.findOne({ 'courier.waybill': awb });
  if (!order) return res.status(200).json({ received: true });

  const statusChanged = status !== order.courier.status;
  order.courier.status = status;
  order.courier.statusType = statusType;
  order.courier.instructions = instructions;
  order.courier.lastSyncedAt = new Date();

  const mappedStatus = delhiveryService.mapDelhiveryStatusToOrderStatus(status);
  if (mappedStatus && mappedStatus !== order.status) {
    order.status = mappedStatus;
    if (mappedStatus === 'shipped' && !order.shippedAt) order.shippedAt = new Date();
    if (mappedStatus === 'delivered') order.deliveredAt = new Date();
    order.statusHistory.push({ status: mappedStatus, note: `Delhivery webhook: ${status}${instructions ? ` — ${instructions}` : ''}` });
  } else if (statusChanged) {
    order.statusHistory.push({ status: order.status, note: `Delhivery webhook update: ${status}${instructions ? ` — ${instructions}` : ''}` });
  }

  await order.save();
  res.status(200).json({ received: true });
};

module.exports = { delhiveryWebhook };