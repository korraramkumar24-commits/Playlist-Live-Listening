const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Track = require('../src/models/Track');
const Room = require('../src/models/Room');
const roomService = require('../src/services/roomService');
const logger = require('../src/utils/logger');

const sampleUsers = [
  { name: 'Sample Listener One', username: 'sample_listener_one', email: 'listener1@example.test' },
  { name: 'Sample Listener Two', username: 'sample_listener_two', email: 'listener2@example.test' },
];

const seedSample = async () => {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('The sample seed is disabled in production.');
  }
  const { ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD, SEED_SAMPLE_PASSWORD } = process.env;
  if (!ADMIN_EMAIL || !ADMIN_USERNAME || !ADMIN_PASSWORD || !SEED_SAMPLE_PASSWORD) {
    throw new Error(
      'Set ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD, and SEED_SAMPLE_PASSWORD before seeding.'
    );
  }
  if (ADMIN_PASSWORD.length < 12 || SEED_SAMPLE_PASSWORD.length < 12) {
    throw new Error('Admin and sample passwords must each be at least 12 characters.');
  }

  try {
    await connectDB();

    let admin = await User.findOne({
      $or: [{ email: ADMIN_EMAIL }, { username: ADMIN_USERNAME }, { role: 'admin' }],
    });
    if (!admin) {
      admin = await User.create({
        name: 'System Administrator',
        username: ADMIN_USERNAME,
        email: ADMIN_EMAIL,
        password: ADMIN_PASSWORD,
        role: 'admin',
        status: 'active',
      });
    }

    const users = [admin];
    for (const sample of sampleUsers) {
      let user = await User.findOne({
        $or: [{ email: sample.email }, { username: sample.username }],
      });
      if (!user) {
        user = await User.create({
          ...sample,
          password: SEED_SAMPLE_PASSWORD,
          status: 'active',
          preferences: { favoriteGenres: ['Electronic', 'Indie'] },
        });
      }
      users.push(user);
    }

    const tracks = [
      {
        title: 'Neon Skyline',
        artist: 'The Sample Signals',
        album: 'Demo Sessions',
        durationMs: 210000,
        uri: 'sample:track:neon-skyline',
        externalId: 'demo-neon-skyline',
        provider: 'custom',
        genre: 'Electronic',
      },
      {
        title: 'Afterglow Drive',
        artist: 'The Sample Signals',
        album: 'Demo Sessions',
        durationMs: 196000,
        uri: 'sample:track:afterglow-drive',
        externalId: 'demo-afterglow-drive',
        provider: 'custom',
        genre: 'Indie',
      },
    ];
    for (const track of tracks) {
      await Track.updateOne(
        { provider: track.provider, externalId: track.externalId },
        { $setOnInsert: { ...track, addedBy: admin._id } },
        { upsert: true }
      );
    }

    const title = 'Sample Listening Party';
    let room = await Room.findOne({ host: admin._id, title });
    if (!room) {
      room = await roomService.createRoom(
        {
          title,
          description: 'A demo room created by the development seed.',
          type: 'music',
          genres: ['Electronic', 'Indie'],
          tags: ['demo', 'sample'],
          isPublic: true,
        },
        admin._id
      );
    }

    logger.info(
      `Sample data ready: ${users.length} users, ${tracks.length} tracks, room ${room.code}.`
    );
    logger.info(
      `Sample-user password is supplied through SEED_SAMPLE_PASSWORD; no password is logged.`
    );
  } finally {
    await disconnectDB();
  }
};

seedSample().catch((error) => {
  logger.error(`Failed to seed sample data: ${error.message}`);
  process.exitCode = 1;
});
