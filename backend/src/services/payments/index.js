const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const RazorpayProvider = require('./RazorpayProvider');

let provider;

const getPaymentProvider = () => {
  if (env.PAYMENT_PROVIDER !== 'razorpay') {
    throw new ApiError(503, 'The configured payment provider is not available.');
  }
  if (!provider) provider = new RazorpayProvider();
  return provider;
};

const setPaymentProviderForTests = (testProvider) => {
  provider = testProvider;
};

module.exports = { getPaymentProvider, setPaymentProviderForTests };
