const mongoose = require('mongoose');

const tipSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    room: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Room',
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: [true, 'Tip amount in paise/cents is required'],
      min: [1, 'Tip amount must be at least one minor currency unit'],
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
    },
    paymentIntentId: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    provider: {
      type: String,
      enum: ['razorpay', 'stripe'],
      default: 'razorpay',
      required: true,
    },
    providerOrderId: {
      type: String,
      trim: true,
    },
    providerPaymentId: {
      type: String,
      trim: true,
    },
    platformFee: {
      type: Number,
      min: 0,
      default: 0,
    },
    netAmount: {
      type: Number,
      min: 0,
      default: 0,
    },
    status: {
      type: String,
      enum: ['pending', 'succeeded', 'failed', 'refunded'],
      default: 'pending',
      index: true,
    },
    message: {
      type: String,
      trim: true,
      maxlength: [280, 'Tip message cannot exceed 280 characters'],
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
tipSchema.index({ room: 1, createdAt: -1 });
tipSchema.index({ room: 1, status: 1, createdAt: -1 });
tipSchema.index({ recipient: 1, status: 1 });
tipSchema.index({ sender: 1, createdAt: -1 });
tipSchema.index(
  { provider: 1, providerOrderId: 1 },
  { unique: true, partialFilterExpression: { providerOrderId: { $type: 'string' } } }
);
tipSchema.index(
  { provider: 1, providerPaymentId: 1 },
  { unique: true, partialFilterExpression: { providerPaymentId: { $type: 'string' } } }
);

const Tip = mongoose.model('Tip', tipSchema);

module.exports = Tip;
