const crypto = require('crypto');
const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const PaymentProvider = require('./PaymentProvider');

class RazorpayProvider extends PaymentProvider {
  constructor() {
    super();
    this.keyId = env.RAZORPAY_KEY_ID;
    this.keySecret = env.RAZORPAY_KEY_SECRET;
    this.webhookSecret = env.RAZORPAY_WEBHOOK_SECRET;
    if (!this.keyId.startsWith('rzp_test_')) {
      throw new ApiError(503, 'Razorpay test-mode key is required; live payments are disabled.');
    }
  }

  async request(path, { method = 'GET', body } = {}) {
    if (!this.keyId || !this.keySecret) {
      throw new ApiError(503, 'Razorpay test credentials are not configured.');
    }
    const response = await fetch(`https://api.razorpay.com/v1${path}`, {
      method,
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.keyId}:${this.keySecret}`).toString('base64')}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = await response.json();
    if (!response.ok) {
      throw new ApiError(
        response.status === 429 ? 429 : response.status >= 500 ? 502 : 400,
        result.error?.description || 'Razorpay request failed.'
      );
    }
    return result;
  }

  createOrder({ amount, currency, receipt, notes }) {
    return this.request('/orders', {
      method: 'POST',
      body: { amount, currency, receipt, notes },
    });
  }

  fetchPayment(paymentId) {
    return this.request(`/payments/${encodeURIComponent(paymentId)}`);
  }

  verifyPaymentSignature({ orderId, paymentId, signature }) {
    return this.verifyHmac(`${orderId}|${paymentId}`, signature, this.keySecret);
  }

  verifyWebhookSignature(rawBody, signature) {
    if (!this.webhookSecret) {
      throw new ApiError(503, 'Razorpay webhook secret is not configured.');
    }
    return this.verifyHmac(rawBody, signature, this.webhookSecret);
  }

  verifyHmac(payload, signature, secret) {
    if (typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) return false;
    const expected = crypto.createHmac('sha256', secret).update(payload).digest();
    const supplied = Buffer.from(signature, 'hex');
    return supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  }
}

module.exports = RazorpayProvider;
