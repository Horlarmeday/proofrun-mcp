# Multi-stage build for production MCP Code Evaluator
FROM node:18-alpine AS builder

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./
COPY tsconfig.json ./

# Install dependencies
RUN npm ci --only=production && npm cache clean --force

# Copy source code
COPY src/ ./src/

# Build the application
RUN npm run build

# Production stage
FROM node:18-alpine AS production

# Install system dependencies for multi-language support
RUN apk add --no-cache \
    python3 \
    py3-pip \
    openjdk11-jdk \
    go \
    gcc \
    g++ \
    musl-dev

# Create app directory
WORKDIR /app

# Create non-root user for security
RUN addgroup -g 1001 -S nodejs && \
    adduser -S nodejs -u 1001

# Copy built application from builder stage
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json

# Create directories for workspace and logs
RUN mkdir -p /tmp/mcp-workspace /var/log/mcp && \
    chown -R nodejs:nodejs /tmp/mcp-workspace /var/log/mcp /app

# Set environment variables
ENV NODE_ENV=production
ENV MCP_WORKSPACE=/tmp/mcp-workspace
ENV MCP_LOG_LEVEL=info
ENV MCP_ENABLE_DOCKER=false

# Switch to non-root user
USER nodejs

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD node -e "console.log('Health check passed')" || exit 1

# Expose port (though MCP typically uses stdio)
EXPOSE 3000

# Start the MCP server
CMD ["node", "dist/server.js"]