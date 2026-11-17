const request = require('supertest');
const crypto = require('crypto');
const http = require('http');
const ioClient = require('socket.io-client');
const app = require('../src/app');
const { initSocket } = require('../src/config/socket');
const registerSockets = require('../src/sockets');
const Room = require('../src/models/Room');
const RoomParticipant = require('../src/models/RoomParticipant');
const Tip = require('../src/models/Tip');
const Payout = require('../src/models/Payout');
const ChatMessage = require('../src/models/ChatMessage');
const User = require('../src/models/User');
const { setupTestDB, createTestUser } = require('./helpers');
const { setPaymentProviderForTests } = require('../src/services/payments');
const RazorpayProvider = require('../src/services/payments/RazorpayProvider');
const syncEngine = require('../src/services/syncEngine');

setupTestDB();

describe('Phase 9 - Tips and creator payouts', () => {
  let host;
  let hostToken;
  let sender;
  let senderToken;
  let room;
  let mockProvider;
  let server;
  let ioServer;
  let serverPort;

  const makeCapturedPayment = (paymentId, amount, orderId = 'order_test_1') => ({
    id: paymentId,
    order_id: orderId,
    amount,
    currency: 'INR',
    status: 'captured',
  });

  beforeEach(async () => {
    const hostAuth = await createTestUser({ name: 'Tip Host', username: 'tip_host' });
    host = hostAuth.user;
    hostToken = hostAuth.accessToken;
    const senderAuth = await createTestUser({ name: 'Generous Fan', username: 'tip_sender' });
    sender = senderAuth.user;
    senderToken = senderAuth.accessToken;

    room = await Room.create({
      title: 'Tip Test Room',
      code: `JAM-${Math.random().toString(16).slice(2, 8).toUpperCase()}`,
      host: host._id,
      isPublic: true,
      participants: [
        { user: host._id, role: 'host' },
        { user: sender._id, role: 'listener' },
      ],
    });
    await RoomParticipant.create([
      { room: room._id, user: host._id, role: 'host', isActive: true },
      { room: room._id, user: sender._id, role: 'listener', isActive: true },
    ]);

    mockProvider = {
      createOrder: jest.fn().mockResolvedValue({
        id: 'order_test_1',
        amount: 10000,
        currency: 'INR',
      }),
      verifyPaymentSignature: jest.fn().mockReturnValue(true),
      verifyWebhookSignature: jest.fn().mockReturnValue(true),
      fetchPayment: jest.fn().mockResolvedValue(makeCapturedPayment('pay_test_1', 10000)),
    };
    setPaymentProviderForTests(mockProvider);
  });

  beforeAll((done) => {
    server = http.createServer(app);
    ioServer = initSocket(server);
    registerSockets(ioServer);
    server.listen(0, () => {
      serverPort = server.address().port;
      done();
    });
  });

  afterAll((done) => {
    syncEngine.stopSyncEngine();
    ioServer?.close();
    server.close(done);
  });

  afterEach(() => {
    setPaymentProviderForTests(null);
    syncEngine.stopSyncEngine();
  });

  it('verifies Razorpay checkout and webhook signatures against raw payload bytes', () => {
    const provider = new RazorpayProvider();
    const orderId = 'order_test_signature';
    const paymentId = 'pay_test_signature';
    const checkoutSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    expect(
      provider.verifyPaymentSignature({ orderId, paymentId, signature: checkoutSignature })
    ).toBe(true);
    expect(provider.verifyPaymentSignature({ orderId, paymentId, signature: '0'.repeat(64) })).toBe(
      false
    );

    const rawBody = Buffer.from('{"event":"payment.captured","padding":"exact bytes"}');
    const webhookSignature = crypto
      .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
      .update(rawBody)
      .digest('hex');
    expect(provider.verifyWebhookSignature(rawBody, webhookSignature)).toBe(true);
    expect(provider.verifyWebhookSignature(Buffer.from(`${rawBody} `), webhookSignature)).toBe(
      false
    );
  });

  it('creates pending orders with integer paise and rejects invalid amounts or self-tipping', async () => {
    const created = await request(app)
      .post(`/api/v1/rooms/${room._id}/tips/order`)
      .set('Authorization', `Bearer ${senderToken}`)
      .send({ amount: 10000, currency: 'INR', message: 'Great set!' });
    expect(created.status).toBe(201);
    expect(created.body.data.tip).toMatchObject({
      amount: 10000,
      currency: 'INR',
      status: 'pending',
    });
    expect(created.body.data.order).toMatchObject({
      id: 'order_test_1',
      amount: 10000,
      currency: 'INR',
    });
    expect(mockProvider.createOrder).toHaveBeenCalledWith(
      expect.objectContaining({ amount: 10000, currency: 'INR' })
    );
    expect(await Tip.countDocuments({ status: 'pending' })).toBe(1);

    const tooSmall = await request(app)
      .post(`/api/v1/rooms/${room._id}/tips/order`)
      .set('Authorization', `Bearer ${senderToken}`)
      .send({ amount: 1 });
    expect(tooSmall.status).toBe(400);

    const selfTip = await request(app)
      .post(`/api/v1/rooms/${room._id}/tips/order`)
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ amount: 1000 });
    expect(selfTip.status).toBe(400);
  });

  it('verifies captured payments against provider amount and credits earnings once', async () => {
    const created = await request(app)
      .post(`/api/v1/rooms/${room._id}/tips/order`)
      .set('Authorization', `Bearer ${senderToken}`)
      .send({ amount: 10000, message: 'Lovely music' });
    const tipId = created.body.data.tip.id;
    const socket = ioClient(`http://localhost:${serverPort}`, {
      auth: { token: hostToken },
      transports: ['websocket'],
    });
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve);
      socket.once('connect_error', reject);
    });
    const joined = await new Promise((resolve) => {
      socket.emit('room:join', { roomId: room._id.toString() }, resolve);
    });
    expect(joined.success).toBe(true);

    mockProvider.verifyPaymentSignature.mockReturnValueOnce(false);
    const invalidSignature = await request(app)
      .post('/api/v1/tips/verify')
      .set('Authorization', `Bearer ${senderToken}`)
      .send({
        tipId,
        providerOrderId: 'order_test_1',
        paymentId: 'pay_test_1',
        signature: 'a'.repeat(64),
      });
    expect(invalidSignature.status).toBe(400);
    expect(mockProvider.fetchPayment).not.toHaveBeenCalled();

    mockProvider.fetchPayment.mockResolvedValueOnce(makeCapturedPayment('pay_test_1', 9999));
    const mismatched = await request(app)
      .post('/api/v1/tips/verify')
      .set('Authorization', `Bearer ${senderToken}`)
      .send({
        tipId,
        providerOrderId: 'order_test_1',
        paymentId: 'pay_test_1',
        signature: 'a'.repeat(64),
      });
    expect(mismatched.status).toBe(400);
    expect((await Tip.findById(tipId)).status).toBe('pending');

    mockProvider.fetchPayment.mockResolvedValue(makeCapturedPayment('pay_test_1', 10000));
    const tipReceived = new Promise((resolve) => socket.once('tip:received', resolve));
    const leaderboardUpdated = new Promise((resolve) => socket.once('tip:leaderboard', resolve));
    const systemMessage = new Promise((resolve) => socket.once('chat:message', resolve));
    const verified = await request(app)
      .post('/api/v1/tips/verify')
      .set('Authorization', `Bearer ${senderToken}`)
      .send({
        tipId,
        providerOrderId: 'order_test_1',
        paymentId: 'pay_test_1',
        signature: 'a'.repeat(64),
      });
    expect(verified.status).toBe(200);
    expect(verified.body.data.tip.status).toBe('succeeded');
    expect(verified.body.data.alreadyProcessed).toBe(false);
    await expect(tipReceived).resolves.toMatchObject({
      roomId: room._id.toString(),
      tip: { amount: 10000, currency: 'INR' },
    });
    await expect(leaderboardUpdated).resolves.toMatchObject({
      roomId: room._id.toString(),
      leaderboard: [expect.objectContaining({ totalAmount: 10000, tipCount: 1 })],
    });
    await expect(systemMessage).resolves.toMatchObject({ type: 'system' });

    const repeated = await request(app)
      .post('/api/v1/tips/verify')
      .set('Authorization', `Bearer ${senderToken}`)
      .send({
        tipId,
        providerOrderId: 'order_test_1',
        paymentId: 'pay_test_1',
        signature: 'a'.repeat(64),
      });
    expect(repeated.status).toBe(200);
    expect(repeated.body.data.alreadyProcessed).toBe(true);
    expect(await User.findById(host._id).select('+availableEarningsPaise').lean()).toMatchObject({
      availableEarningsPaise: 9000,
    });
    expect(await ChatMessage.countDocuments({ room: room._id, type: 'system' })).toBe(1);
    socket.close();
  });

  it('processes signed payment webhooks idempotently and rejects invalid signatures', async () => {
    const created = await request(app)
      .post(`/api/v1/rooms/${room._id}/tips/order`)
      .set('Authorization', `Bearer ${senderToken}`)
      .send({ amount: 10000 });
    const payment = makeCapturedPayment('pay_webhook_1', 10000);
    mockProvider.fetchPayment.mockResolvedValue(payment);
    const rawEvent = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: payment } },
    });

    mockProvider.verifyWebhookSignature.mockReturnValueOnce(false);
    const invalid = await request(app)
      .post('/api/v1/webhooks/payments')
      .set('x-razorpay-signature', 'bad')
      .send(rawEvent)
      .set('Content-Type', 'application/json');
    expect(invalid.status).toBe(400);

    const webhook = await request(app)
      .post('/api/v1/webhooks/payments')
      .set('x-razorpay-signature', 'b'.repeat(64))
      .set('Content-Type', 'application/json')
      .send(rawEvent);
    expect(webhook.status).toBe(200);
    expect(webhook.body.data.processed).toBe(true);

    const duplicate = await request(app)
      .post('/api/v1/webhooks/payments')
      .set('x-razorpay-signature', 'b'.repeat(64))
      .set('Content-Type', 'application/json')
      .send(rawEvent);
    expect(duplicate.status).toBe(200);
    expect(duplicate.body.data.duplicate).toBe(true);
    expect(await Tip.findById(created.body.data.tip.id)).toMatchObject({ status: 'succeeded' });
    expect(await User.findById(host._id).select('+availableEarningsPaise').lean()).toMatchObject({
      availableEarningsPaise: 9000,
    });
    expect(await ChatMessage.countDocuments({ room: room._id, type: 'system' })).toBe(1);
  });

  it('returns personal tip history, earnings aggregation, and reserves payout balances', async () => {
    mockProvider.createOrder.mockResolvedValueOnce({
      id: 'order_test_2',
      amount: 100000,
      currency: 'INR',
    });
    mockProvider.fetchPayment.mockResolvedValueOnce(
      makeCapturedPayment('pay_test_2', 100000, 'order_test_2')
    );
    const secondOrder = await request(app)
      .post(`/api/v1/rooms/${room._id}/tips/order`)
      .set('Authorization', `Bearer ${senderToken}`)
      .send({ amount: 100000 });
    await request(app)
      .post('/api/v1/tips/verify')
      .set('Authorization', `Bearer ${senderToken}`)
      .send({
        tipId: secondOrder.body.data.tip.id,
        providerOrderId: 'order_test_2',
        paymentId: 'pay_test_2',
        signature: 'a'.repeat(64),
      })
      .expect(200);
    expect(await Tip.countDocuments({ recipient: host._id, status: 'succeeded' })).toBe(1);

    const history = await request(app)
      .get('/api/v1/tips/history?direction=sent&page=1&limit=1')
      .set('Authorization', `Bearer ${senderToken}`);
    expect(history.status).toBe(200);
    expect(history.body.data.tips).toHaveLength(1);
    expect(history.body.meta.totalCount).toBe(1);

    const earnings = await request(app)
      .get('/api/v1/creators/earnings')
      .set('Authorization', `Bearer ${hostToken}`);
    expect(earnings.status).toBe(200);
    expect(earnings.body.data).toMatchObject({
      currency: 'INR',
      platformFeePercent: 10,
      total: 100000,
      platformFee: 10000,
      net: 90000,
      availableBalance: 90000,
    });
    expect(earnings.body.data.perRoom).toHaveLength(1);
    expect(earnings.body.data.perDay).toHaveLength(1);

    const payout = await request(app)
      .post('/api/v1/creators/payouts')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ amount: 20000 });
    expect(payout.status).toBe(201);
    expect(payout.body.data.payout).toMatchObject({
      amount: 20000,
      currency: 'INR',
      status: 'pending',
    });
    expect(await User.findById(host._id).select('availableEarningsPaise').lean()).toMatchObject({
      availableEarningsPaise: 70000,
    });

    const payoutHistory = await request(app)
      .get('/api/v1/creators/payouts?page=1&limit=10')
      .set('Authorization', `Bearer ${hostToken}`);
    expect(payoutHistory.status).toBe(200);
    expect(payoutHistory.body.data.payouts).toHaveLength(1);
    expect(await Payout.countDocuments({ user: host._id })).toBe(1);

    const insufficient = await request(app)
      .post('/api/v1/creators/payouts')
      .set('Authorization', `Bearer ${hostToken}`)
      .send({ amount: 80000 });
    expect(insufficient.status).toBe(400);
    expect(
      (await User.findById(host._id).select('availableEarningsPaise').lean()).availableEarningsPaise
    ).toBe(70000);

    expect(await Tip.countDocuments({ status: 'succeeded' })).toBe(1);
  });
});
