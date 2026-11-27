
FROM node:22-alpine

ENV NODE_ENV=production

WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm install --omit=dev && npm cache clean --force

# Copy application folders
COPY src ./src
COPY scripts ./scripts
COPY docs ./docs

# Use non-root user
USER node

# Expose application port
EXPOSE 5000

# Start server
CMD ["node", "src/server.js"]
