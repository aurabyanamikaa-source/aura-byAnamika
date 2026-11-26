const express = require('express');
const router = express.Router();
const { delhiveryWebhook } = require('../controllers/delhiveryController');

router.post('/webhook', delhiveryWebhook);

module.exports = router;