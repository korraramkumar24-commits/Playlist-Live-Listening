const { createClient } = require('redis');
const { createAdapter } = require('@socket.io/redis-adapter');
const RedisStore = require('rate-limit-redis').default;
const env = require('./env');
const logger = require('../utils/logger');

let client;
let subscriber;

const createRateLimitStore = (prefix) => {
  if (!env.REDIS_URL) return undefined;
  if (!client) client = createClient({ url: env.REDIS_URL });
  return new RedisStore({
    prefix,
    sendCommand: (...args) => client.sendCommand(args),
  });
};

const connectRedis = async (io) => {
  if (!env.REDIS_URL) {
    logger.info('REDIS_URL is not set; using process-local rate limits and Socket.IO adapter.');
    return false;
  }

  if (!client) client = createClient({ url: env.REDIS_URL });
  if (!subscriber) subscriber = client.duplicate();
  client.on('error', (error) => logger.error(`Redis client error: ${error.message}`));
  subscriber.on('error', (error) => logger.error(`Redis subscriber error: ${error.message}`));

  await Promise.all([client.connect(), subscriber.connect()]);
  io.adapter(createAdapter(client, subscriber));
  logger.info('Redis connected; Socket.IO broadcasts and HTTP rate limits are shared.');
  return true;
};

const consumeEventBudget = async (key, windowMs) => {
  if (!env.REDIS_URL) return null;
  if (!client?.isReady) throw new Error('Redis is not connected for socket rate limiting.');
  const count = await client.eval(
    `local count = redis.call('INCR', KEYS[1])
     if count == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
     return count`,
    { keys: [key], arguments: [String(windowMs)] }
  );
  return Number(count);
};

const presenceKeys = (roomId, userId) => ({
  roomUsers: `presence:room:${roomId}:users`,
  userSockets: `presence:room:${roomId}:user:${userId}:sockets`,
});

const addPresenceSocket = async (roomId, userId, socketId) => {
  if (!env.REDIS_URL) return null;
  const keys = presenceKeys(roomId, userId);
  await client
    .multi()
    .sAdd(keys.roomUsers, userId)
    .sAdd(keys.userSockets, socketId)
    .expire(keys.roomUsers, 120)
    .expire(keys.userSockets, 120)
    .exec();
  return true;
};

const refreshPresenceSocket = async (roomId, userId, socketId) => {
  if (!env.REDIS_URL) return;
  if (!client?.isReady) throw new Error('Redis is not connected for room presence refresh.');
  const keys = presenceKeys(roomId, userId);
  await client
    .multi()
    .sAdd(keys.roomUsers, userId)
    .sAdd(keys.userSockets, socketId)
    .expire(keys.roomUsers, 120)
    .expire(keys.userSockets, 120)
    .exec();
};

const removePresenceSocket = async (roomId, userId, socketId) => {
  if (!env.REDIS_URL) return null;
  const keys = presenceKeys(roomId, userId);
  const result = await client.eval(
    `redis.call('SREM', KEYS[1], ARGV[1])
     local socketCount = redis.call('SCARD', KEYS[1])
     if socketCount == 0 then
       redis.call('DEL', KEYS[1])
       redis.call('SREM', KEYS[2], ARGV[2])
     end
     return {socketCount, redis.call('SCARD', KEYS[2])}`,
    { keys: [keys.userSockets, keys.roomUsers], arguments: [socketId, userId] }
  );
  const [socketCount, participantCount] = result.map(Number);
  return {
    userStillPresent: socketCount > 0,
    participantCount,
    activeUserIds: await client.sMembers(keys.roomUsers),
  };
};

const getRoomPresence = async (roomId) => {
  if (!env.REDIS_URL) return null;
  if (!client?.isReady) throw new Error('Redis is not connected for room presence lookup.');
  const roomUsers = `presence:room:${roomId}:users`;
  const activeUserIds = await client.sMembers(roomUsers);
  for (const userId of activeUserIds) {
    const { userSockets } = presenceKeys(roomId, userId);
    if ((await client.sCard(userSockets)) === 0) {
      await client.sRem(roomUsers, userId);
    }
  }
  const remainingUserIds = await client.sMembers(roomUsers);
  return { activeUserIds: remainingUserIds, participantCount: remainingUserIds.length };
};

const disconnectRedis = async () => {
  const clients = [client, subscriber].filter((connection) => connection?.isOpen);
  await Promise.all(clients.map((connection) => connection.quit()));
  client = null;
  subscriber = null;
};

module.exports = {
  connectRedis,
  createRateLimitStore,
  consumeEventBudget,
  addPresenceSocket,
  refreshPresenceSocket,
  removePresenceSocket,
  getRoomPresence,
  disconnectRedis,
};
