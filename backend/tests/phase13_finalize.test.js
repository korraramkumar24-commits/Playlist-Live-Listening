const http = require('http');
const request = require('supertest');
const ioClient = require('socket.io-client');
const app = require('../src/app');
const { initSocket } = require('../src/config/socket');
const registerSockets = require('../src/sockets');
const { setupTestDB, createTestUser } = require('./helpers');
const syncEngine = require('../src/services/syncEngine');

setupTestDB();

describe('Phase 13 - Finalization security and API documentation', () => {
  let server;
  let ioServer;
  let serverPort;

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

  it('serves the interactive Swagger UI and an OpenAPI 3 definition', async () => {
    const ui = await request(app).get('/api/docs/');
    expect(ui.status).toBe(200);
    expect(ui.text).toContain('Swagger UI');

    const spec = await request(app).get('/api/docs/openapi.json');
    expect(spec.status).toBe(200);
    expect(spec.body.openapi).toBe('3.0.3');
    expect(spec.body.components.securitySchemes.bearerAuth.scheme).toBe('bearer');
    expect(spec.body.paths['/auth/register'].post).toBeDefined();
  });

  it('rejects credentialed browser requests from unlisted CORS origins', async () => {
    const response = await request(app)
      .options('/api/v1/health')
      .set('Origin', 'https://malicious.example')
      .set('Access-Control-Request-Method', 'GET');

    expect(response.status).toBe(403);
    expect(response.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects object-valued email input instead of treating it as a Mongo query', async () => {
    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({
        email: { $gt: '' },
        password: 'irrelevant-password',
      });

    expect(response.status).toBe(400);
    expect(response.body.success).toBe(false);
  });

  it('disconnects a socket that exceeds the per-user event budget', async () => {
    const { accessToken } = await createTestUser({
      name: 'Flood Test',
      username: 'flood_test',
      email: 'flood-test@example.com',
    });
    const socket = ioClient(`http://127.0.0.1:${serverPort}`, {
      auth: { token: accessToken },
      transports: ['websocket'],
      reconnection: false,
    });

    try {
      await new Promise((resolve, reject) => {
        const timeout = setTimeout(
          () => reject(new Error('Socket flood guard did not disconnect')),
          5000
        );
        socket.once('connect_error', (error) => {
          clearTimeout(timeout);
          reject(error);
        });
        socket.once('connect', () => {
          socket.once('socket:rate_limited', () => {
            clearTimeout(timeout);
            resolve();
          });
          for (let index = 0; index <= 100; index += 1) socket.emit('phase13:flood-test');
        });
      });
      expect(socket.connected).toBe(false);
    } finally {
      socket.close();
    }
  });
});
