const nodemailer = require('nodemailer');
const env = require('../config/env');
const logger = require('../utils/logger');

let transporter = null;

/**
 * Get or initialize nodemailer transporter
 */
const getTransporter = () => {
  if (!transporter) {
    if (env.NODE_ENV === 'production') {
      const { SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS } = process.env;
      if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) {
        throw new Error(
          'SMTP_HOST, SMTP_USER, and SMTP_PASS are required to send production email.'
        );
      }

      transporter = nodemailer.createTransport({
        host: SMTP_HOST,
        port: parseInt(SMTP_PORT, 10) || 587,
        secure: SMTP_SECURE === 'true',
        auth: {
          user: SMTP_USER,
          pass: SMTP_PASS,
        },
      });
    } else {
      // Development stream transport that simulates email delivery without throwing
      transporter = nodemailer.createTransport({
        streamTransport: true,
        newline: 'unix',
        buffer: true,
      });
    }
  }
  return transporter;
};

const escapeHtml = (value = '') =>
  value.replace(/[&<>"']/g, (character) => {
    const entities = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character];
  });

/**
 * Send password reset email
 * @param {object} param0 - { to, name, resetToken }
 */
const sendPasswordResetEmail = async ({ to, name, resetToken }) => {
  const resetUrl = `${env.CLIENT_URL}/reset-password/${resetToken}`;
  const safeName = escapeHtml(name || 'there');

  if (env.NODE_ENV === 'development') {
    logger.info(`[Password Reset Requested] User: ${name} (${to})`);
    logger.info(`[Password Reset URL]: ${resetUrl}`);
  }

  try {
    const mailOptions = {
      from: `"Playlist Jam Support" <${process.env.EMAIL_FROM || 'noreply@playlistjam.com'}>`,
      to,
      subject: 'Password Reset Request - Playlist & Live Listening Party',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 8px;">
          <h2 style="color: #1DB954;">Playlist Jam</h2>
          <p>Hi ${safeName},</p>
          <p>You requested a password reset for your account. Please click the button below to reset your password. This link is valid for 1 hour.</p>
          <div style="margin: 30px 0;">
            <a href="${resetUrl}" style="background-color: #1DB954; color: white; padding: 12px 24px; text-decoration: none; border-radius: 24px; font-weight: bold; display: inline-block;">Reset Password</a>
          </div>
          <p style="color: #666; font-size: 14px;">If you did not request a password reset, you can safely ignore this email.</p>
          <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;" />
          <p style="color: #999; font-size: 12px;">Link: <a href="${resetUrl}">${resetUrl}</a></p>
        </div>
      `,
    };

    const mailer = getTransporter();
    const info = await mailer.sendMail(mailOptions);
    return { success: true, messageId: info.messageId, resetUrl };
  } catch (error) {
    logger.error(`Failed to send password reset email: ${error.message}`);
    throw error;
  }
};

module.exports = {
  sendPasswordResetEmail,
};
