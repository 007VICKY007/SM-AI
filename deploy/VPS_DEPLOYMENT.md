# SMCC-AI — VPS Production Deployment Guide

## 1. Prerequisites (Ubuntu 22.04 / 24.04 VPS)
- 4+ vCPU, 8 GB RAM, 60+ GB SSD
- Docker & Docker Compose v2 installed
- Domain DNS `A` record pointing `app.yourdomain.com` → your VPS IPv4 address
- Firewall ports open: `22` (SSH), `80` (HTTP), `443` (HTTPS) — keep `5432`, `6379`, `4100`, `4200` closed publicly

## 2. Configure Production Secrets
```bash
git clone https://github.com/007VICKY007/SM-AI.git /opt/smcc-ai
cd /opt/smcc-ai/deploy
cp .env.production.example .env.production
# Generate strong secrets:
#   openssl rand -hex 32   -> JWT_SECRET
#   openssl rand -base64 32 -> ENCRYPTION_KEY
nano .env.production
```

## 3. Launch with Automatic HTTPS (Caddy)
```bash
docker compose -f docker-compose.prod.yaml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yaml ps
```
Caddy automatically provisions and renews Let's Encrypt TLS certificates for `https://app.yourdomain.com` and exposes your Remote MCP endpoint at `https://app.yourdomain.com/mcp`.

## 4. Automated Daily PostgreSQL Backups
```bash
chmod +x /opt/smcc-ai/deploy/backup-postgres.sh
# Add daily 02:00 AM cron job:
(crontab -l 2>/dev/null; echo "0 2 * * * /opt/smcc-ai/deploy/backup-postgres.sh >> /var/log/smcc-backup.log 2>&1") | crontab -
```
To restore a backup:
```bash
gunzip -c /var/backups/smcc-ai/smcc_prod_YYYYMMDD_HHMMSS.sql.gz | docker exec -i smcc-postgres psql -U smcc_user -d smcc_prod
```
