const mongoose = require('mongoose');
const crypto = require('crypto');
const env = require('../config/env');

const ALGORITHM = 'aes-256-gcm';

// Helper to derive 32-byte key from env.ENCRYPTION_KEY
const getDerivedKey = () => {
  return crypto.createHash('sha256').update(env.ENCRYPTION_KEY).digest();
};

const musicConnectionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['spotify', 'itunes', 'apple', 'soundcloud'],
      default: 'spotify',
      required: true,
    },
    providerUserId: {
      type: String,
      trim: true,
      default: '',
    },
    encryptedAccessToken: {
      type: String,
      required: true,
      select: false,
    },
    encryptedRefreshToken: {
      type: String,
      required: true,
      select: false,
    },
    iv: {
      type: String,
      required: true,
      select: false,
    },
    refreshIv: {
      type: String,
      required: true,
      select: false,
    },
    accessAuthTag: {
      type: String,
      required: true,
      select: false,
    },
    refreshAuthTag: {
      type: String,
      required: true,
      select: false,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    scope: [
      {
        type: String,
      },
    ],
    profileUrl: {
      type: String,
      default: '',
    },
    product: {
      type: String,
      default: 'premium',
    },
    isConnected: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

// Compound unique index: one connection per provider per user
musicConnectionSchema.index({ user: 1, provider: 1 }, { unique: true });

/**
 * Encrypt and store OAuth tokens
 * @param {string} accessToken
 * @param {string} refreshToken
 * @param {Date} expiresAt
 */
musicConnectionSchema.methods.setTokens = function (accessToken, refreshToken, expiresAt) {
  const key = getDerivedKey();

  const encrypt = (text) => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
    let encrypted = cipher.update(text, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    return { encrypted, iv: iv.toString('hex'), authTag: cipher.getAuthTag().toString('hex') };
  };

  const access = encrypt(accessToken);
  const refresh = encrypt(refreshToken);
  this.iv = access.iv;
  this.refreshIv = refresh.iv;
  this.encryptedAccessToken = access.encrypted;
  this.encryptedRefreshToken = refresh.encrypted;
  this.accessAuthTag = access.authTag;
  this.refreshAuthTag = refresh.authTag;
  this.expiresAt = expiresAt;
};

/**
 * Decrypt stored OAuth tokens
 * @returns {{ accessToken: string, refreshToken: string }}
 */
musicConnectionSchema.methods.getDecryptedTokens = function () {
  const key = getDerivedKey();

  if (!this.accessAuthTag || !this.refreshAuthTag || !this.refreshIv) {
    const decryptLegacy = (encryptedText) => {
      const decipher = crypto.createDecipheriv('aes-256-cbc', key, Buffer.from(this.iv, 'hex'));
      let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
      decrypted += decipher.final('utf8');
      return decrypted;
    };
    return {
      accessToken: decryptLegacy(this.encryptedAccessToken),
      refreshToken: decryptLegacy(this.encryptedRefreshToken),
    };
  }

  const decrypt = (encryptedText, ivHex, authTagHex) => {
    const decipher = crypto.createDecipheriv(ALGORITHM, key, Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(authTagHex, 'hex'));
    let decrypted = decipher.update(encryptedText, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  };

  return {
    accessToken: decrypt(this.encryptedAccessToken, this.iv, this.accessAuthTag),
    refreshToken: decrypt(this.encryptedRefreshToken, this.refreshIv, this.refreshAuthTag),
  };
};

const MusicConnection = mongoose.model('MusicConnection', musicConnectionSchema);

module.exports = MusicConnection;
