const delhivery = require('../config/delhivery');

// Maps Delhivery's shipment status onto our internal Order.status enum
// (pending | confirmed | processing | shipped | delivered | cancelled | refunded).
// Only the forward-shipment statuses are mapped since Aura only ships forward orders.
const STATUS_MAP = {
  Manifested: 'processing',
  'Not Picked': 'processing',
  'In Transit': 'shipped',
  Pending: 'shipped',
  Dispatched: 'shipped',
  Delivered: 'delivered',
  RTO: 'cancelled',
};

const mapDelhiveryStatusToOrderStatus = (status) => STATUS_MAP[status] || null;

const authHeaders = () => ({
  Authorization: `Token ${delhivery.token}`,
  Accept: 'application/json',
});

// @desc  Check whether a pincode is serviceable by Delhivery
const checkPincodeServiceability = async (pincode) => {
  const url = `${delhivery.baseUrl}/c/api/pin-codes/json/?filter_codes=${encodeURIComponent(pincode)}`;
  const response = await fetch(url, { headers: authHeaders() });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, data };
};

// @desc  Create a forward shipment for a paid/COD order
// order: the Mongoose Order document (with shippingAddress populated)
// totalWeightGrams: pre-computed shipment weight in grams
const createShipment = async ({ order, totalWeightGrams }) => {
  if (!delhivery.token) throw new Error('DELHIVERY_API_TOKEN is not configured');
  if (!delhivery.pickupLocation) throw new Error('DELHIVERY_PICKUP_LOCATION is not configured');

  const addr = order.shippingAddress || {};
  const fullAddress = [addr.address1, addr.address2].filter(Boolean).join(', ');

  const shipment = {
    name: `${addr.firstName || ''} ${addr.lastName || ''}`.trim() || 'Customer',
    add: fullAddress,
    pin: addr.postalCode,
    city: addr.city,
    state: addr.state,
    country: addr.country || 'India',
    phone: addr.phone,
    order: order.orderNumber,
    payment_mode: order.paymentMethod === 'cod' ? 'COD' : 'Prepaid',
    cod_amount: order.paymentMethod === 'cod' ? order.total : '',
    products_desc: (order.items || []).map((i) => i.name).join(', ').slice(0, 500),
    quantity: String((order.items || []).reduce((sum, i) => sum + (i.quantity || 1), 0)),
    total_amount: order.total,
    weight: String(totalWeightGrams),
    shipping_mode: 'Surface',
    seller_name: delhivery.clientName || undefined,
  };

  const payload = {
    shipments: [shipment],
    pickup_location: { name: delhivery.pickupLocation },
  };

  const url = `${delhivery.baseUrl}/api/cmu/create.json`;
  const body = `format=json&data=${JSON.stringify(payload)}`;

  const response = await fetch(url, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body,
  });

  const text = await response.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }

  return { ok: response.ok, data };
};

// @desc  Fetch current tracking status for a waybill
const trackShipment = async (waybill) => {
  const url = `${delhivery.baseUrl}/api/v1/packages/json/?waybill=${encodeURIComponent(waybill)}`;
  const response = await fetch(url, { headers: { ...authHeaders(), 'Content-Type': 'application/json' } });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, data };
};

// @desc  Cancel a shipment (only allowed while Manifested / In Transit / Pending)
const cancelShipment = async (waybill) => {
  const url = `${delhivery.baseUrl}/api/p/edit`;
  const response = await fetch(url, {
    method: 'POST',
    headers: { ...authHeaders(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ waybill, cancellation: 'true' }),
  });
  const data = await response.json().catch(() => null);
  return { ok: response.ok, data };
};

// @desc  Pull the {status, statusType, instructions} out of a track API
// response, being defensive about the exact shape Delhivery returns.
const extractStatusFromTrackResponse = (data) => {
  const shipmentData = data?.ShipmentData?.[0]?.Shipment || data?.ShipmentData?.[0] || null;
  const statusBlock = shipmentData?.Status || shipmentData?.status;
  if (!statusBlock) return null;
  return {
    status: statusBlock.Status || statusBlock.status || null,
    statusType: statusBlock.StatusType || statusBlock.statusType || null,
    statusDateTime: statusBlock.StatusDateTime || statusBlock.statusDateTime || null,
    instructions: statusBlock.Instructions || statusBlock.instructions || '',
  };
};

module.exports = {
  checkPincodeServiceability,
  createShipment,
  trackShipment,
  cancelShipment,
  extractStatusFromTrackResponse,
  mapDelhiveryStatusToOrderStatus,
};