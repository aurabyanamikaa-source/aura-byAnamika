const express = require('express');
const router = express.Router();
const { protect, admin } = require('../middleware/auth');
const { createOrder, getMyOrders, getOrder, getAllOrders, updateOrderStatus, getOrderStats, shipOrder, syncOrderTracking, cancelOrderShipment } = require('../controllers/orderController');

// Login is required to place an order (payment is tied to the logged-in user)
router.post('/', protect, createOrder);
router.get('/my', protect, getMyOrders);
router.get('/admin/all', protect, admin, getAllOrders);
router.get('/admin/stats', protect, admin, getOrderStats);
router.get('/:id', protect, getOrder);
router.put('/:id/status', protect, admin, updateOrderStatus);

// Delhivery courier integration
router.post('/:id/ship', protect, admin, shipOrder);
router.post('/:id/track/sync', protect, admin, syncOrderTracking);
router.post('/:id/ship/cancel', protect, admin, cancelOrderShipment);

module.exports = router;