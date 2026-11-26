const Order = require('../models/Order');
const Product = require('../models/Product');
const Coupon = require('../models/Coupon');
const User = require('../models/User');
const { Settings } = require('../models/index');
const delhiveryConfig = require('../config/delhivery');
const delhiveryService = require('../services/delhiveryService');

// Reads the live commerce settings (tax rate, free shipping threshold, shipping cost)
// instead of relying on hardcoded USD-era defaults.
const getCommerceSettings = async () => {
  const rows = await Settings.find({ key: { $in: ['tax_rate', 'free_shipping_threshold', 'shipping_cost'] } }).lean();
  const map = {};
  rows.forEach(r => (map[r.key] = r.value));
  return {
    taxRate: Number(map.tax_rate ?? 8),
    freeShippingThreshold: Number(map.free_shipping_threshold ?? 100),
    shippingCost: Number(map.shipping_cost ?? 9.99),
  };
};

// @desc   Create order
// @route  POST /api/orders
const createOrder = async (req, res) => {
  const { items, shippingAddress, billingAddress, paymentMethod, couponCode, customerNote } = req.body;

  // Delhivery (and any real courier) can't book a pickup without these —
  // fail fast with a clear message instead of a raw Mongoose validation error.
  const requiredShippingFields = ['firstName', 'lastName', 'address1', 'city', 'postalCode', 'country', 'phone'];
  for (const field of requiredShippingFields) {
    if (!shippingAddress?.[field]) {
      return res.status(400).json({ success: false, message: `Shipping ${field.replace(/([A-Z])/g, ' $1').toLowerCase()} is required` });
    }
  }

  // Validate items and calculate total
  let subtotal = 0;
  const orderItems = [];

  for (const item of items) {
    const product = await Product.findById(item.product);
    if (!product || !product.isActive) {
      return res.status(400).json({ success: false, message: `Product ${item.product} not available` });
    }
    if (product.trackInventory && product.stock < item.quantity) {
      return res.status(400).json({ success: false, message: `Insufficient stock for ${product.name}` });
    }
    const price = product.salePrice || product.price;
    subtotal += price * item.quantity;
    orderItems.push({
      product: product._id,
      name: product.name,
      image: product.thumbnail,
      price,
      quantity: item.quantity,
      size: item.size,
      color: item.color,
      sku: product.sku,
    });
  }

  let discount = 0;
  let couponId = null;
  if (couponCode) {
    const coupon = await Coupon.findOne({ code: couponCode.toUpperCase() });
    if (coupon) {
      const validity = coupon.isValid(subtotal, req.user._id);
      if (validity.valid) {
        discount = coupon.calculateDiscount(subtotal);
        couponId = coupon._id;
        // Mark coupon used
        coupon.usedCount += 1;
        coupon.usedBy.push(req.user._id);
        await coupon.save();
      }
    }
  }

  const { taxRate, freeShippingThreshold, shippingCost: baseShippingCost } = await getCommerceSettings();
  const shippingCost = subtotal >= freeShippingThreshold ? 0 : baseShippingCost;
  const tax = subtotal * (taxRate / 100);
  const total = subtotal + shippingCost + tax - discount;

  const order = await Order.create({
    user: req.user._id,
    items: orderItems,
    shippingAddress,
    billingAddress: billingAddress || shippingAddress,
    paymentMethod,
    subtotal: Math.round(subtotal * 100) / 100,
    shippingCost: Math.round(shippingCost * 100) / 100,
    tax: Math.round(tax * 100) / 100,
    discount: Math.round(discount * 100) / 100,
    total: Math.round(total * 100) / 100,
    coupon: couponId,
    couponCode: couponCode?.toUpperCase(),
    customerNote,
    statusHistory: [{ status: 'pending', note: 'Order placed' }],
  });

  // Update product stock
  for (const item of orderItems) {
    await Product.findByIdAndUpdate(item.product, {
      $inc: { stock: -item.quantity, soldCount: item.quantity },
    });
  }

  const populated = await Order.findById(order._id).populate('items.product', 'name thumbnail');
  res.status(201).json({ success: true, data: populated });
};

// @desc   Get user orders
// @route  GET /api/orders
const getMyOrders = async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 10;
  const skip = (page - 1) * limit;
  const [orders, total] = await Promise.all([
    Order.find({ user: req.user._id }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments({ user: req.user._id }),
  ]);
  res.json({ success: true, data: orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

// @desc   Get single order
// @route  GET /api/orders/:id
const getOrder = async (req, res) => {
  const order = await Order.findById(req.params.id).populate('items.product', 'name thumbnail');
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
  if (req.user.role === 'customer' && order.user?.toString() !== req.user._id.toString()) {
    return res.status(403).json({ success: false, message: 'Not authorized' });
  }
  res.json({ success: true, data: order });
};

// --- ADMIN ---

// @desc   Get all orders (admin)
// @route  GET /api/orders/admin/all
const getAllOrders = async (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = 20;
  const skip = (page - 1) * limit;
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.search) filter.$or = [
    { orderNumber: { $regex: req.query.search, $options: 'i' } },
    { 'shippingAddress.firstName': { $regex: req.query.search, $options: 'i' } },
  ];

  const [orders, total] = await Promise.all([
    Order.find(filter).populate('user', 'firstName lastName email').sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
    Order.countDocuments(filter),
  ]);
  res.json({ success: true, data: orders, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
};

// @desc   Update order status (admin)
// @route  PUT /api/orders/:id/status
const updateOrderStatus = async (req, res) => {
  const { status, note, trackingNumber, trackingUrl } = req.body;
  const order = await Order.findById(req.params.id).populate('items.product', 'weight');
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  order.status = status;
  order.statusHistory.push({ status, note, updatedBy: req.user._id });
  if (trackingNumber) order.trackingNumber = trackingNumber;
  if (trackingUrl) order.trackingUrl = trackingUrl;
  if (status === 'shipped') order.shippedAt = new Date();
  if (status === 'delivered') order.deliveredAt = new Date();

  // Auto-book the Delhivery shipment the moment an admin moves an order into
  // processing/confirmed — this is the review checkpoint before it goes to
  // the courier. Never let a Delhivery failure block the status update
  // itself; just record why it didn't ship so it's visible in the order and
  // can be retried manually via the "Create Shipment" button.
  let shipmentWarning = null;
  if (['processing', 'confirmed'].includes(status) && !order.courier?.waybill) {
    const shipResult = await bookDelhiveryShipment(order, req.user._id);
    if (!shipResult.success) {
      shipmentWarning = shipResult.message;
      order.statusHistory.push({ status: order.status, note: `Delhivery auto-ship skipped: ${shipResult.message}`, updatedBy: req.user._id });
    }
  }

  await order.save();
  res.json({ success: true, data: order, shipmentWarning });
};

// @desc   Get order stats (admin)
// @route  GET /api/orders/admin/stats
const getOrderStats = async (req, res) => {
  const [stats, revenueByDay] = await Promise.all([
    Order.aggregate([
      { $group: {
        _id: null,
        totalOrders: { $sum: 1 },
        totalRevenue: { $sum: '$total' },
        pendingOrders: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
        processingOrders: { $sum: { $cond: [{ $eq: ['$status', 'processing'] }, 1, 0] } },
      }},
    ]),
    Order.aggregate([
      { $match: { createdAt: { $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000) } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, revenue: { $sum: '$total' }, orders: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
  ]);
  res.json({ success: true, data: { ...(stats[0] || {}), revenueByDay } });
};

// --- DELHIVERY COURIER INTEGRATION ---

// Shared core logic for booking a Delhivery shipment against an order.
// Used both by the manual "Create Shipment" admin action and by the
// auto-trigger in updateOrderStatus below. Mutates `order` in memory
// (caller is responsible for order.save()) and never throws — always
// returns a { success, message } shape so callers can decide whether to
// treat a failure as fatal (manual route) or just log it (auto-trigger).
const bookDelhiveryShipment = async (order, updatedByUserId) => {
  if (order.courier?.waybill) {
    return { success: false, message: 'A Delhivery shipment already exists for this order' };
  }
  if (['cancelled', 'refunded'].includes(order.status)) {
    return { success: false, message: `Cannot ship an order that is ${order.status}` };
  }
  if (order.paymentMethod !== 'cod' && order.paymentStatus !== 'paid') {
    return { success: false, message: 'Order is not paid yet' };
  }

  // items.product needs to be populated with `weight` for an accurate figure;
  // callers that pass a lean/unpopulated order will just fall back to the default.
  const totalWeightGrams = order.items.reduce((sum, item) => {
    const perUnit = item.product?.weight || delhiveryConfig.defaultWeightGrams;
    return sum + perUnit * item.quantity;
  }, 0) || delhiveryConfig.defaultWeightGrams;

  let result;
  try {
    result = await delhiveryService.createShipment({ order, totalWeightGrams });
  } catch (err) {
    return { success: false, message: err.message || 'Delhivery request failed' };
  }

  const pkg = result.data?.packages?.[0];
  if (!result.ok || !pkg || pkg.status !== 'Success' || !pkg.waybill) {
    const reason = pkg?.remarks?.join?.(', ') || result.data?.rmk || 'Delhivery rejected the shipment';
    return { success: false, message: reason, data: result.data };
  }

  order.courier = {
    provider: 'delhivery',
    waybill: pkg.waybill,
    status: 'Manifested',
    statusType: 'UD',
    pickupLocation: delhiveryConfig.pickupLocation,
    lastSyncedAt: new Date(),
  };
  order.trackingNumber = pkg.waybill;
  order.trackingUrl = `https://www.delhivery.com/track-v2/package/${pkg.waybill}`;
  if (order.status === 'pending' || order.status === 'confirmed') order.status = 'processing';
  order.statusHistory.push({ status: order.status, note: `Delhivery shipment created (AWB ${pkg.waybill})`, updatedBy: updatedByUserId });

  return { success: true, waybill: pkg.waybill };
};

// Shared core logic for pulling the latest status from Delhivery and
// applying it to an order. Mutates `order` in memory (caller saves it).
// Returns { success, message } — never throws, so both the manual "Sync
// Status" button and the background auto-sync poller can use this safely.
const syncShipmentStatus = async (order, updatedByUserId = null) => {
  if (!order.courier?.waybill) {
    return { success: false, message: 'No Delhivery shipment exists for this order yet' };
  }

  let result;
  try {
    result = await delhiveryService.trackShipment(order.courier.waybill);
  } catch (err) {
    return { success: false, message: err.message || 'Delhivery request failed' };
  }

  const info = delhiveryService.extractStatusFromTrackResponse(result.data);
  if (!info || !info.status) {
    return { success: false, message: 'No tracking data returned by Delhivery yet', data: result.data };
  }

  const statusChanged = info.status !== order.courier.status;
  order.courier.status = info.status;
  order.courier.statusType = info.statusType;
  order.courier.instructions = info.instructions;
  order.courier.lastSyncedAt = new Date();

  const mappedStatus = delhiveryService.mapDelhiveryStatusToOrderStatus(info.status);
  if (mappedStatus && mappedStatus !== order.status) {
    order.status = mappedStatus;
    if (mappedStatus === 'shipped' && !order.shippedAt) order.shippedAt = new Date();
    if (mappedStatus === 'delivered') order.deliveredAt = new Date();
    order.statusHistory.push({ status: mappedStatus, note: `Delhivery status: ${info.status}${info.instructions ? ` — ${info.instructions}` : ''}`, updatedBy: updatedByUserId });
  } else if (statusChanged) {
    order.statusHistory.push({ status: order.status, note: `Delhivery update: ${info.status}${info.instructions ? ` — ${info.instructions}` : ''}`, updatedBy: updatedByUserId });
  }

  return { success: true, changed: statusChanged };
};

// @desc   Create a Delhivery shipment for an order and store the waybill
// @route  POST /api/orders/:id/ship
const shipOrder = async (req, res) => {
  const order = await Order.findById(req.params.id).populate('items.product', 'weight');
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  const result = await bookDelhiveryShipment(order, req.user._id);
  if (!result.success) {
    return res.status(400).json({ success: false, message: result.message, data: result.data });
  }

  await order.save();
  res.json({ success: true, data: order });
};

// @desc   Pull the latest status from Delhivery for an order's shipment
// @route  POST /api/orders/:id/track/sync
const syncOrderTracking = async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

  const result = await syncShipmentStatus(order, req.user._id);
  if (!result.success) {
    return res.status(400).json({ success: false, message: result.message, data: result.data });
  }

  await order.save();
  res.json({ success: true, data: order });
};

// @desc   Cancel the Delhivery shipment for an order
// @route  POST /api/orders/:id/ship/cancel
const cancelOrderShipment = async (req, res) => {
  const order = await Order.findById(req.params.id);
  if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
  if (!order.courier?.waybill) {
    return res.status(400).json({ success: false, message: 'No Delhivery shipment exists for this order' });
  }

  let result;
  try {
    result = await delhiveryService.cancelShipment(order.courier.waybill);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message || 'Delhivery request failed' });
  }

  if (!result.ok) {
    return res.status(400).json({ success: false, message: 'Delhivery rejected the cancellation', data: result.data });
  }

  order.status = 'cancelled';
  order.courier.status = 'Cancelled';
  order.courier.lastSyncedAt = new Date();
  order.statusHistory.push({ status: 'cancelled', note: 'Delhivery shipment cancelled', updatedBy: req.user._id });
  await order.save();

  res.json({ success: true, data: order });
};

module.exports = { createOrder, getMyOrders, getOrder, getAllOrders, updateOrderStatus, getOrderStats, shipOrder, syncOrderTracking, cancelOrderShipment, bookDelhiveryShipment, syncShipmentStatus };