const mongoose = require('mongoose');

const participantSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    role: {
      type: String,
      enum: ['host', 'co-host', 'listener'],
      default: 'listener',
      required: true,
    },
    joinedAt: {
      type: Date,
      default: Date.now,
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
    socketId: {
      type: String,
    },
    isMuted: {
      type: Boolean,
      default: false,
    },
    mutedUntil: {
      type: Date,
      default: null,
    },
  },
  { _id: true }
);

const queueItemSchema = new mongoose.Schema(
  {
    track: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Track',
      required: true,
    },
    addedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    addedAt: {
      type: Date,
      default: Date.now,
    },
    votes: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    voteCount: {
      type: Number,
      default: 0,
    },
    upvotes: {
      type: Number,
      default: 0,
    },
    downvotes: {
      type: Number,
      default: 0,
    },
    score: {
      type: Number,
      default: 0,
    },
    isPinned: {
      type: Boolean,
      default: false,
    },
    order: {
      type: Number,
      default: 0,
    },
  },
  { _id: true }
);

const chatMessageSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: [1000, 'Chat message cannot exceed 1000 characters'],
    },
    type: {
      type: String,
      enum: ['user', 'system', 'dj'],
      default: 'user',
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const playbackStateSchema = new mongoose.Schema(
  {
    currentTrack: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Track',
      default: null,
    },
    isPlaying: {
      type: Boolean,
      default: false,
    },
    positionMs: {
      type: Number,
      default: 0,
    },
    seekPosition: {
      type: Number,
      default: 0, // In seconds for backwards compatibility
    },
    startedAtServerTime: {
      type: Number, // server epoch ms
      default: null,
    },
    lastUpdatedAt: {
      type: Date,
      default: Date.now,
    },
    updatedAt: {
      type: Date,
      default: Date.now,
    },
    startedAt: {
      type: Date,
      default: null,
    },
    playbackRate: {
      type: Number,
      default: 1.0,
    },
  },
  { _id: false }
);

const roomSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      maxlength: [100, 'Room name cannot exceed 100 characters'],
    },
    title: {
      type: String,
      trim: true,
      maxlength: [100, 'Room title cannot exceed 100 characters'],
    },
    code: {
      type: String,
      unique: true,
      uppercase: true,
      trim: true,
      required: true,
    },
    inviteCode: {
      type: String,
      uppercase: true,
      trim: true,
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, 'Description cannot exceed 500 characters'],
      default: '',
    },
    type: {
      type: String,
      enum: ['music', 'podcast'],
      default: 'music',
    },
    genres: [
      {
        type: String,
        trim: true,
      },
    ],
    tags: [
      {
        type: String,
        trim: true,
      },
    ],
    language: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: [32, 'Room language cannot exceed 32 characters'],
      default: '',
    },
    hostUsername: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    isPublic: {
      type: Boolean,
      default: true,
    },
    isPrivate: {
      type: Boolean,
      default: false,
    },
    chatEnabled: {
      type: Boolean,
      default: true,
    },
    queueMode: {
      type: String,
      enum: ['host-only', 'open', 'vote'],
      default: 'open',
    },
    maxParticipants: {
      type: Number,
      default: 50,
    },
    passcode: {
      type: String,
      trim: true,
      select: false,
    },
    host: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Primary room host is required'],
    },
    currentPlaylist: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Playlist',
    },
    playbackState: {
      type: playbackStateSchema,
      default: () => ({}),
    },
    participants: [participantSchema],
    queue: [queueItemSchema],
    history: [
      {
        track: {
          type: mongoose.Schema.Types.ObjectId,
          ref: 'Track',
        },
        playedAt: {
          type: Date,
          default: Date.now,
        },
      },
    ],
    skipVotes: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    chatMessages: [chatMessageSchema],
    settings: {
      allowGuestQueue: {
        type: Boolean,
        default: true,
      },
      queueMode: {
        type: String,
        enum: ['host-only', 'open', 'vote'],
        default: 'open',
      },
      voteToSkipThreshold: {
        type: Number,
        default: 0.5, // 50% of listeners must vote to skip
        min: 0.1,
        max: 1.0,
      },
      aiDjEnabled: {
        type: Boolean,
        default: true,
      },
      chatEnabled: {
        type: Boolean,
        default: true,
      },
      maxParticipants: {
        type: Number,
        default: 50,
      },
      downvoteSkipThreshold: {
        type: Number,
        default: 0.5,
        min: 0.1,
        max: 1.0,
      },
      queueOrderMode: {
        type: String,
        enum: ['score', 'manual'],
        default: 'score',
      },
      maxQueuePerUser: {
        type: Number,
        default: 10,
      },
      allowSelfVoting: {
        type: Boolean,
        default: true,
      },
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    closedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
roomSchema.index({ host: 1 });
roomSchema.index({ isActive: 1, isPublic: 1 });
roomSchema.index({ isActive: 1, isPrivate: 1 });
roomSchema.index({ isActive: 1, isPublic: 1, type: 1, language: 1, createdAt: -1 });
roomSchema.index({ isActive: 1, isPublic: 1, genres: 1, createdAt: -1 });
roomSchema.index(
  {
    title: 'text',
    name: 'text',
    tags: 'text',
    genres: 'text',
    hostUsername: 'text',
  },
  { language_override: 'textIndexLanguage' }
);
roomSchema.index({ 'participants.user': 1 });
roomSchema.index({ createdAt: -1 });

/**
 * Pre-save hook: sync title/name, code/inviteCode, and isPublic/isPrivate
 */
roomSchema.pre('save', function (next) {
  if (this.title && !this.name) {
    this.name = this.title;
  } else if (this.name && !this.title) {
    this.title = this.name;
  }

  if (this.code && !this.inviteCode) {
    this.inviteCode = this.code;
  } else if (this.inviteCode && !this.code) {
    this.code = this.inviteCode;
  }

  if (this.isModified('isPublic')) {
    this.isPrivate = !this.isPublic;
  } else if (this.isModified('isPrivate')) {
    this.isPublic = !this.isPrivate;
  }

  if (this.maxParticipants) {
    this.settings.maxParticipants = this.maxParticipants;
  }
  if (this.queueMode) {
    this.settings.queueMode = this.queueMode;
    this.settings.allowGuestQueue = this.queueMode !== 'host-only';
  }
  if (this.chatEnabled !== undefined) {
    this.settings.chatEnabled = this.chatEnabled;
  }

  next();
});

/**
 * Authoritative Server Position Calculator in Milliseconds
 * Formula: position = positionMs + (now - startedAtServerTime)
 *
 * @param {number} [trackDurationMs]
 * @returns {number} position in ms
 */
roomSchema.methods.getAuthoritativePositionMs = function (trackDurationMs) {
  if (!this.playbackState || !this.playbackState.isPlaying) {
    return (
      this.playbackState?.positionMs ||
      (this.playbackState?.seekPosition ? this.playbackState.seekPosition * 1000 : 0)
    );
  }

  let basePos = 0;
  if (this.playbackState.positionMs) {
    basePos = this.playbackState.positionMs;
  }
  if (this.playbackState.seekPosition) {
    const secInMs = this.playbackState.seekPosition * 1000;
    if (secInMs > basePos) {
      basePos = secInMs;
    }
  }

  const startTime =
    this.playbackState.startedAtServerTime ||
    (this.playbackState.lastUpdatedAt
      ? new Date(this.playbackState.lastUpdatedAt).getTime()
      : Date.now());

  const elapsedMs = Math.max(0, Date.now() - startTime) * (this.playbackState.playbackRate || 1.0);
  const calculatedPos = basePos + elapsedMs;

  if (trackDurationMs && trackDurationMs > 0) {
    return Math.min(Math.max(0, calculatedPos), trackDurationMs);
  }

  return Math.max(0, calculatedPos);
};

/**
 * Authoritative Server Position Calculator in Seconds (Backwards Compatibility)
 * Returns exact elapsed position in seconds.
 *
 * @param {number} [trackDurationMs]
 * @returns {number} position in seconds
 */
roomSchema.methods.getAuthoritativePosition = function (trackDurationMs) {
  return this.getAuthoritativePositionMs(trackDurationMs) / 1000;
};

const Room = mongoose.model('Room', roomSchema);

module.exports = Room;
