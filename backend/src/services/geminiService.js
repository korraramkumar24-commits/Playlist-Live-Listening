const { geminiClient, modelName } = require('../config/gemini');
const logger = require('../utils/logger');

/**
 * Gemini AI Music Service
 * Uses Google Gemini API (@google/genai) for smart playlist curation,
 * real-time DJ commentary, and dynamic song vibe suggestions.
 */

/**
 * Generate a smart playlist using Gemini AI
 * @param {object} params - { prompt, mood, genre, count }
 * @returns {Promise<Array<{ title: string, artist: string, genre: string, durationMs: number, bpm: number, energy: number, vibe: string }>>}
 */
const generateSmartPlaylist = async ({ prompt, mood = 'upbeat', genre = 'Pop', count = 5 }) => {
  const targetCount = Math.min(Math.max(count, 3), 15);

  if (geminiClient) {
    try {
      const systemInstruction = `You are an elite music DJ, musicologist, and streaming playlist curator.
Your task is to generate a cohesive, exciting, and musically flowing playlist based on the user's prompt, mood, and genre.
Return valid JSON only containing an array of tracks under the key "tracks".
Each track must have:
- "title": song title
- "artist": artist name
- "album": album name
- "genre": music genre
- "durationMs": estimated duration in milliseconds (between 120000 and 360000)
- "bpm": approximate tempo (between 70 and 160)
- "energy": number between 0.1 and 1.0
- "vibe": 1 short phrase describing the vibe (e.g. "Late night drive synthwave", "High-energy festival peak")`;

      const userPrompt = `Create a playlist with exactly ${targetCount} songs for:
Prompt: "${prompt || 'Awesome listening party mix'}"
Mood: "${mood}"
Target Genre: "${genre}"

Return ONLY JSON format:
{
  "playlistName": "Creative name for this playlist",
  "playlistDescription": "Catchy 1-sentence description",
  "tracks": [
    {
      "title": "Song Title",
      "artist": "Artist",
      "album": "Album",
      "genre": "Genre",
      "durationMs": 210000,
      "bpm": 120,
      "energy": 0.8,
      "vibe": "Energetic bassline"
    }
  ]
}`;

      // Call Gemini API using @google/genai models.generateContent
      const response = await geminiClient.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: `${systemInstruction}\n\n${userPrompt}` }] }],
        config: {
          responseMimeType: 'application/json',
          temperature: 0.7,
        },
      });

      const responseText = response.text;
      if (responseText) {
        const parsed = JSON.parse(responseText);
        if (parsed.tracks && Array.isArray(parsed.tracks)) {
          return {
            name: parsed.playlistName || `${mood.toUpperCase()} Jam Mix`,
            description:
              parsed.playlistDescription || `Curated by Gemini AI based on: ${prompt || mood}`,
            tracks: parsed.tracks,
          };
        }
      }
    } catch (err) {
      logger.warn(
        `Gemini API generation failed (${err.message}). Using intelligent heuristic fallback.`
      );
    }
  }

  // Heuristic Fallback if Gemini key is missing or offline
  const fallbackPresets = [
    {
      title: 'Blinding Lights',
      artist: 'The Weeknd',
      album: 'After Hours',
      genre: 'Synthwave',
      durationMs: 200000,
      bpm: 171,
      energy: 0.9,
      vibe: 'High-octane neon night drive',
    },
    {
      title: 'Levitating',
      artist: 'Dua Lipa',
      album: 'Future Nostalgia',
      genre: 'Disco Pop',
      durationMs: 203000,
      bpm: 103,
      energy: 0.85,
      vibe: 'Funky roller disco groove',
    },
    {
      title: 'Starboy',
      artist: 'The Weeknd ft. Daft Punk',
      album: 'Starboy',
      genre: 'R&B / Electronic',
      durationMs: 230000,
      bpm: 93,
      energy: 0.8,
      vibe: 'Smooth late-night swagger',
    },
    {
      title: 'Get Lucky',
      artist: 'Daft Punk ft. Pharrell',
      album: 'Random Access Memories',
      genre: 'Funk',
      durationMs: 248000,
      bpm: 116,
      energy: 0.82,
      vibe: 'Timeless upbeat festival anthem',
    },
    {
      title: 'Midnight City',
      artist: 'M83',
      album: "Hurry Up, We're Dreaming",
      genre: 'Indie Electronic',
      durationMs: 243000,
      bpm: 105,
      energy: 0.88,
      vibe: 'Epic saxophone climax',
    },
    {
      title: 'As It Was',
      artist: 'Harry Styles',
      album: "Harry's House",
      genre: 'Indie Pop',
      durationMs: 167000,
      bpm: 174,
      energy: 0.75,
      vibe: 'Bittersweet nostalgic bounce',
    },
    {
      title: 'One More Time',
      artist: 'Daft Punk',
      album: 'Discovery',
      genre: 'French House',
      durationMs: 320000,
      bpm: 123,
      energy: 0.95,
      vibe: 'Euphoric house party classic',
    },
  ];

  const selected = fallbackPresets.slice(0, targetCount);
  return {
    name: `${mood.charAt(0).toUpperCase() + mood.slice(1)} ${genre} Mix`,
    description: `Smart playlist generated for ${mood} mood and ${genre} vibes.`,
    tracks: selected,
  };
};

/**
 * Get intelligent track recommendations based on seed tracks and mood
 * @param {object} params - { seedTracks, mood, count }
 */
const getTrackRecommendations = async ({ seedTracks = [], mood = 'upbeat', count = 5 }) => {
  if (geminiClient) {
    try {
      const seedList = seedTracks.map((t) => `${t.title} by ${t.artist} (${t.genre})`).join(', ');
      const prompt = `Based on these currently playing/seed songs: [${seedList}], recommend ${count} similar high-vibe tracks that match the mood "${mood}".
Return ONLY a valid JSON object:
{
  "recommendations": [
    {
      "title": "Song Title",
      "artist": "Artist",
      "genre": "Genre",
      "reason": "Why this song fits seamlessly next in the queue"
    }
  ]
}`;

      const response = await geminiClient.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { responseMimeType: 'application/json' },
      });

      const parsed = JSON.parse(response.text);
      if (parsed.recommendations) {
        return parsed.recommendations;
      }
    } catch (err) {
      logger.warn(
        `Gemini recommendations call failed (${err.message}). Using fallback recommendations.`
      );
    }
  }

  return [
    {
      title: "Don't Start Now",
      artist: 'Dua Lipa',
      genre: 'Nu-Disco',
      reason: 'Matches energetic bassline and crowd momentum.',
    },
    {
      title: 'Save Your Tears',
      artist: 'The Weeknd',
      genre: 'Synth-pop',
      reason: 'Complements 80s synth texture and tempo.',
    },
    {
      title: 'Music Sounds Better With You',
      artist: 'Stardust',
      genre: 'House',
      reason: 'Seamless dancefloor continuity.',
    },
  ];
};

/**
 * Generate real-time AI DJ Commentary for Jam Rooms
 * @param {object} params - { currentTrack, nextTrack, roomMood, participantCount }
 */
const getAiDjCommentary = async ({
  currentTrack,
  nextTrack,
  roomMood = 'party',
  participantCount = 1,
}) => {
  if (geminiClient) {
    try {
      const prompt = `You are a charismatic, cool, and upbeat Live Radio DJ hosting a virtual listening party with ${participantCount} listeners.
Currently playing: "${currentTrack?.title || 'Unknown'}" by "${currentTrack?.artist || 'Unknown'}".
Next up: "${nextTrack?.title || 'Unknown'}" by "${nextTrack?.artist || 'Unknown'}".
The room mood is: "${roomMood}".

Write a single, 1-to-2 sentence smooth, energetic on-air voiceover transition. Keep it natural, hype, and concise!`;

      const response = await geminiClient.models.generateContent({
        model: modelName,
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: { temperature: 0.9 },
      });

      const text = response.text?.trim();
      if (text) {
        return text.replace(/^"|"$/g, '');
      }
    } catch (err) {
      logger.warn(`Gemini DJ commentary failed (${err.message}). Using fallback DJ voice.`);
    }
  }

  const currentTitle = currentTrack?.title || 'this track';
  const nextTitle = nextTrack?.title
    ? `"${nextTrack.title}" by ${nextTrack.artist}`
    : 'another banger';
  return `That was incredible energy with ${currentTitle}! Up next, keeping the vibe high for everyone in the room: ${nextTitle}!`;
};

module.exports = {
  generateSmartPlaylist,
  getTrackRecommendations,
  getAiDjCommentary,
};
