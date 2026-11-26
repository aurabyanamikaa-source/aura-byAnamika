// Delhivery B2C API config.
// Docs: staging base = https://staging-express.delhivery.com
//       production base = https://track.delhivery.com
const DELHIVERY_ENV = process.env.DELHIVERY_ENV === 'production' ? 'production' : 'staging';

const BASE_URLS = {
  staging: 'https://staging-express.delhivery.com',
  production: 'https://track.delhivery.com',
};

const baseUrl = BASE_URLS[DELHIVERY_ENV];
const token = process.env.DELHIVERY_API_TOKEN;
const pickupLocation = process.env.DELHIVERY_PICKUP_LOCATION;
const clientName = process.env.DELHIVERY_CLIENT_NAME || '';
const defaultWeightGrams = Number(process.env.DELHIVERY_DEFAULT_WEIGHT_GRAMS || 500);
const webhookToken = process.env.DELHIVERY_WEBHOOK_TOKEN || '';

if (!token) {
  console.warn('⚠️  DELHIVERY_API_TOKEN not set — Delhivery shipment/tracking calls will fail.');
}
if (!pickupLocation) {
  console.warn('⚠️  DELHIVERY_PICKUP_LOCATION not set — Delhivery shipment creation will fail.');
}

module.exports = { baseUrl, token, pickupLocation, clientName, defaultWeightGrams, webhookToken, env: DELHIVERY_ENV };