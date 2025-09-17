# Docker Deployment Guide

This directory contains Docker configurations for deploying the MCP Code Evaluator server in containerized environments.

## Quick Start

### Basic Deployment

```bash
# Build and start the container
docker-compose up -d

# View logs
docker-compose logs -f mcp-code-evaluator

# Stop the container
docker-compose down
```

### With Optional Services

```bash
# Start with Redis caching
docker-compose --profile cache up -d

# Start with PostgreSQL database
docker-compose --profile database up -d

# Start with all services
docker-compose --profile cache --profile database up -d
```

## Configuration

### Environment Variables

The container supports these environment variables:

- `NODE_ENV`: Runtime environment (default: production)
- `MCP_LOG_LEVEL`: Logging level (debug, info, warn, error)
- `MCP_WORKSPACE`: Workspace directory for code execution
- `MCP_TIMEOUT`: Execution timeout in milliseconds
- `MCP_ENABLE_DOCKER`: Enable Docker sandboxing (false in container)

### Volume Mounts

- `mcp-workspace`: Code execution workspace
- `mcp-logs`: Application logs
- `/app/configs`: Configuration files (read-only)

## Security Features

### Resource Limits
- CPU: 2 cores maximum, 0.5 core reserved
- Memory: 1GB maximum, 256MB reserved
- Temporary filesystem with size limit

### Security Options
- No new privileges
- Read-only root filesystem where possible
- Non-root user execution
- Isolated network namespace

## Production Deployment

### Prerequisites

1. Docker Engine 20.10+
2. Docker Compose 2.0+
3. Sufficient disk space for workspaces

### Deployment Steps

1. **Clone and prepare:**
   ```bash
   git clone <repository>
   cd MCP-Servers
   mkdir -p docker/workspace docker/logs
   ```

2. **Configure environment:**
   ```bash
   cp .env.example .env
   # Edit .env file with your settings
   ```

3. **Build and deploy:**
   ```bash
   cd docker
   docker-compose up -d
   ```

4. **Verify deployment:**
   ```bash
   docker-compose ps
   docker-compose logs mcp-code-evaluator
   ```

### Health Monitoring

The container includes health checks:

```bash
# Check container health
docker-compose ps

# View health check logs
docker inspect mcp-code-evaluator --format='{{.State.Health}}'
```

## Scaling

### Horizontal Scaling

```bash
# Scale to multiple instances
docker-compose up -d --scale mcp-code-evaluator=3

# Use with load balancer
# (configure nginx/haproxy separately)
```

### Resource Scaling

Modify `docker-compose.yml`:

```yaml
deploy:
  resources:
    limits:
      cpus: '4.0'        # Increase CPU
      memory: 2G         # Increase memory
    reservations:
      cpus: '1.0'
      memory: 512M
```

## Maintenance

### Log Management

```bash
# View logs
docker-compose logs -f

# Rotate logs (automatic with json-file driver)
docker system prune -f

# Clean up old containers
docker-compose down --remove-orphans
```

### Updates

```bash
# Pull latest changes
git pull origin main

# Rebuild and restart
docker-compose build --no-cache
docker-compose up -d
```

### Backup

```bash
# Backup workspace
docker run --rm -v mcp-workspace:/data -v $(pwd):/backup \
  alpine tar czf /backup/workspace-backup.tar.gz -C /data .

# Backup with database (if using)
docker-compose exec postgres pg_dump -U mcp_user mcp_evaluator > backup.sql
```

## Troubleshooting

### Common Issues

1. **Container won't start:**
   ```bash
   docker-compose logs mcp-code-evaluator
   # Check for permission issues or missing dependencies
   ```

2. **Out of disk space:**
   ```bash
   docker system df
   docker system prune -af --volumes
   ```

3. **Performance issues:**
   ```bash
   docker stats
   # Monitor resource usage and adjust limits
   ```

### Debug Mode

Run with debug logging:

```bash
docker-compose down
docker-compose up -e MCP_LOG_LEVEL=debug
```

## Advanced Configuration

### Custom Networks

```yaml
networks:
  mcp-network:
    driver: bridge
    ipam:
      config:
        - subnet: 172.20.0.0/16
```

### SSL/TLS (for HTTP mode)

1. Mount certificates:
   ```yaml
   volumes:
     - ./certs:/app/certs:ro
   ```

2. Set environment variables:
   ```yaml
   environment:
     - HTTPS_CERT=/app/certs/cert.pem
     - HTTPS_KEY=/app/certs/key.pem
   ```

### Integration with CI/CD

Example GitHub Actions workflow:

```yaml
name: Deploy MCP Server

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - name: Deploy to server
        run: |
          docker-compose build
          docker-compose up -d
```

This Docker setup provides a production-ready, secure, and scalable deployment for the MCP Code Evaluator server.