const mongoose = require('mongoose');

const payoutSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    amount: {
      type: Number,
      required: [true, 'Payout amount in paise/cents is required'],
      min: [1, 'Payout amount must be at least one minor currency unit'],
    },
    currency: {
      type: String,
      default: 'INR',
      uppercase: true,
    },
    stripeTransferId: {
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
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'processing', 'paid', 'failed'],
      default: 'pending',
      index: true,
    },
    adminReason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    processedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    destinationBankOrAccount: {
      type: String,
      default: '',
    },
    processedAt: {
      type: Date,
      default: null,
    },
    failureReason: {
      type: String,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
payoutSchema.index({ user: 1, status: 1 });
payoutSchema.index({ createdAt: -1 });

const Payout = mongoose.model('Payout', payoutSchema);

module.exports = Payout;
