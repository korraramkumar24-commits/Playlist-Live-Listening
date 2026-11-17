class MusicProvider {
  async search() {
    throw new Error('MusicProvider.search must be implemented');
  }

  async getTrack() {
    throw new Error('MusicProvider.getTrack must be implemented');
  }

  async getAuthUrl() {
    throw new Error('MusicProvider.getAuthUrl must be implemented');
  }

  async exchangeCode() {
    throw new Error('MusicProvider.exchangeCode must be implemented');
  }

  async refreshToken() {
    throw new Error('MusicProvider.refreshToken must be implemented');
  }
}

module.exports = MusicProvider;
