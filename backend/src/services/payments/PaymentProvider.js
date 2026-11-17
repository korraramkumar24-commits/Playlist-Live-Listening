class PaymentProvider {
  createOrder() {
    throw new Error('createOrder must be implemented by a payment provider.');
  }

  fetchPayment() {
    throw new Error('fetchPayment must be implemented by a payment provider.');
  }

  verifyPaymentSignature() {
    throw new Error('verifyPaymentSignature must be implemented by a payment provider.');
  }

  verifyWebhookSignature() {
    throw new Error('verifyWebhookSignature must be implemented by a payment provider.');
  }
}

module.exports = PaymentProvider;
