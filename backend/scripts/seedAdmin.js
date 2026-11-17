const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const logger = require('../src/utils/logger');

const seedAdmin = async () => {
  try {
    const { ADMIN_EMAIL, ADMIN_USERNAME, ADMIN_PASSWORD } = process.env;
    if (!ADMIN_EMAIL || !ADMIN_USERNAME || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12) {
      throw new Error(
        'Set ADMIN_EMAIL, ADMIN_USERNAME, and ADMIN_PASSWORD (at least 12 characters) before seeding.'
      );
    }

    await connectDB();

    const existingAdmin = await User.findOne({
      $or: [{ email: ADMIN_EMAIL }, { username: ADMIN_USERNAME }, { role: 'admin' }],
    });

    if (existingAdmin) {
      logger.info(`Admin user already exists in database: ${existingAdmin.email} (${existingAdmin.username})`);
      await disconnectDB();
      process.exit(0);
    }

    const admin = new User({
      name: 'System Administrator',
      username: ADMIN_USERNAME,
      email: ADMIN_EMAIL,
      password: ADMIN_PASSWORD,
      role: 'admin',
      status: 'active',
      bio: 'Platform administrator and lead curator.',
      preferences: {
        favoriteGenres: ['Electronic', 'Synthwave', 'French House'],
        theme: 'dark',
      },
    });

    await admin.save();

    logger.info('=======================================================');
    logger.info(' First Administrator Account Created Successfully!    ');
    logger.info(` Name:     ${admin.name}`);
    logger.info(` Email:    ${admin.email}`);
    logger.info(` Username: ${admin.username}`);
    logger.info('=======================================================');

    await disconnectDB();
    process.exit(0);
  } catch (error) {
    logger.error(`Failed to seed admin account: ${error.message}`);
    await disconnectDB();
    process.exit(1);
  }
};

seedAdmin();
