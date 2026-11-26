const Order = require('../models/Order');
const delhiveryConfig = require('../config/delhivery');

// Background fallback for real-time status updates. Delhivery's webhook
// (see controllers/delhiveryController.js) is the "instant" path, but it
// only works once the Scan Push Webhook Requirement Document has been
// submitted to Delhivery and enabled on their side. Until/unless that's
// done — or as a safety net even after it is — this poller periodically
// pulls the latest status for every order that has a waybill and hasn't
// reached a terminal state yet, so statuses keep moving without anyone
// clicking "Sync Status" by hand.
const ENABLED = process.env.DELHIVERY_AUTO_SYNC !== 'false';
const INTERVAL_MINUTES = Number(process.env.DELHIVERY_AUTO_SYNC_INTERVAL_MINUTES || 15);

let running = false;

const runSyncPass = async () => {
  if (running) return; // don't overlap runs if one is still in flight
  running = true;
  try {
    // Lazy-require so this util can be required from index.js early during
    // startup without caring about controller load order.
    const { syncShipmentStatus } = require('../controllers/orderController');

    const orders = await Order.find({
      'courier.waybill': { $exists: true, $ne: null },
      status: { $in: ['processing', 'shipped'] },
    });

    if (orders.length === 0) return;

    console.log(`🔄 Delhivery auto-sync: checking ${orders.length} order(s)...`);
    for (const order of orders) {
      try {
        const result = await syncShipmentStatus(order, null);
        if (result.success) await order.save();
      } catch (err) {
        console.error(`Delhivery auto-sync failed for order ${order.orderNumber}:`, err.message);
      }
    }
  } catch (err) {
    console.error('Delhivery auto-sync pass failed:', err.message);
  } finally {
    running = false;
  }
};

const startDelhiveryAutoSync = () => {
  if (!ENABLED) {
    console.log('ℹ️  Delhivery auto-sync disabled (DELHIVERY_AUTO_SYNC=false)');
    return;
  }
  if (!delhiveryConfig.token) {
    console.log('ℹ️  Delhivery auto-sync skipped — DELHIVERY_API_TOKEN not set');
    return;
  }
  console.log(`🔄 Delhivery auto-sync enabled — checking every ${INTERVAL_MINUTES} minute(s)`);
  setInterval(runSyncPass, INTERVAL_MINUTES * 60 * 1000);
};

module.exports = { startDelhiveryAutoSync };