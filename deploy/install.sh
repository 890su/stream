#!/usr/bin/env bash
# Install or update Stream on srv-150, isolated from other projects.
# Run on the server:  sudo bash deploy/install.sh [git-ref]
# Idempotent: re-running updates the code to <git-ref> (default: main) and restarts the container.
set -euo pipefail

REF="${1:-main}"
REPO="https://github.com/890su/stream.git"
ROOT=/srv/stream
APP="$ROOT/app"
ENV_FILE="$ROOT/.env"
PORT=3790
TASKS_PORT=3795   # the tasks app of invited people (CONCEPT.md §2.16); 3791 is the Belarus order bot's

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo"; exit 1; }
command -v docker >/dev/null || { echo "Docker is required"; exit 1; }
docker compose version >/dev/null || { echo "Docker Compose plugin is required"; exit 1; }

# Dedicated system user without login and home: the container runs as this uid.
id stream >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin stream
UID_S=$(id -u stream); GID_S=$(id -g stream)

install -d -m 755 "$ROOT"
install -d -m 700 -o stream -g stream "$ROOT/data" "$ROOT/backups"

# Code: public repository, owned by root, read-only for the service.
# The code this update replaces (kept across the re-exec below): the agent desktop is touched only if its files changed.
if [ "${STREAM_INSTALL_REEXEC:-}" != 1 ]; then export STREAM_INSTALL_PREV="$(git -C "$APP" rev-parse HEAD 2>/dev/null || true)"; fi
if [ -d "$APP/.git" ]; then
  git -C "$APP" fetch --quiet origin
else
  git clone --quiet "$REPO" "$APP"
fi
git -C "$APP" checkout --quiet --detach "origin/$REF" 2>/dev/null || git -C "$APP" checkout --quiet --detach "$REF"
echo "Code: $(git -C "$APP" log -1 --format='%h %s')"
# Bash reads a script as it runs: continue with the version just checked out, not the old one.
if [ "${STREAM_INSTALL_REEXEC:-}" != 1 ]; then STREAM_INSTALL_REEXEC=1 exec /usr/bin/bash "$APP/deploy/install.sh" "$REF"; fi

# Secrets: generated once on the server, never in git.
if [ ! -f "$ENV_FILE" ]; then
  ( umask 077
    {
      echo "STREAM_OWNER_TOKEN=$(openssl rand -hex 32)"
      echo "STREAM_UID=$UID_S"
      echo "STREAM_GID=$GID_S"
    } > "$ENV_FILE" )
  echo "Created $ENV_FILE with a new owner token (read it with: sudo grep TOKEN $ENV_FILE)"
fi
# Phone companion token (opens only /api/phone/*), added to older .env files too.
if ! grep -q '^STREAM_PHONE_TOKEN=' "$ENV_FILE"; then
  echo "STREAM_PHONE_TOKEN=$(openssl rand -hex 32)" >> "$ENV_FILE"
  echo "Added a phone token to $ENV_FILE (read it with: sudo grep PHONE $ENV_FILE)"
fi
# Viber bridge token (opens only /api/viber/*; the agent desktop gets it, deploy/DESKTOP.md).
if ! grep -q '^STREAM_VIBER_TOKEN=' "$ENV_FILE"; then
  echo "STREAM_VIBER_TOKEN=$(openssl rand -hex 32)" >> "$ENV_FILE"
  echo "Added a Viber bridge token to $ENV_FILE"
fi
grep -Eq '^ANTHROPIC_API_KEY=.+' "$ENV_FILE" && echo "AI: ANTHROPIC_API_KEY is set" || echo "AI: ANTHROPIC_API_KEY is missing in $ENV_FILE - task triage is off"
# Telegram bot tokens: report which are set (never their values).
for KEY in STREAM_TG_BY_BOT_TOKEN STREAM_TG_PL_BOT_TOKEN; do
  if grep -Eq "^$KEY=[0-9]+:[A-Za-z0-9_-]{30,}[[:space:]]*$" "$ENV_FILE"; then echo "Telegram: $KEY is set"
  elif grep -q "^$KEY=" "$ENV_FILE"; then echo "Telegram: $KEY looks malformed (expected 123456789:AA..., no quotes or spaces)"
  elif grep -qi "$KEY" "$ENV_FILE"; then echo "Telegram: $KEY found, but not at the start of a line or with spaces around ="
  else echo "Telegram: $KEY is missing in $ENV_FILE (deploy/TELEGRAM.md)"; fi
done
# WhatsApp linked devices (deploy/WHATSAPP.md): on with STREAM_WA_<ACCOUNT>_ENABLED=1; the session keys stay in the data
# volume. PL is on unless the owner wrote STREAM_WA_PL_ENABLED=0 (owner's decision 2026-11-20).
if ! grep -q '^STREAM_WA_PL_ENABLED=' "$ENV_FILE"; then
  echo "STREAM_WA_PL_ENABLED=1" >> "$ENV_FILE"
  echo "Enabled WhatsApp PL in $ENV_FILE"
fi
grep -Eq '^STREAM_WA_PL_ENABLED=1[[:space:]]*$' "$ENV_FILE" && echo "WhatsApp: PL enabled" || echo "WhatsApp: PL off (STREAM_WA_PL_ENABLED in $ENV_FILE is not 1, deploy/WHATSAPP.md)"
# Google Calendar (deploy/GOOGLE.md): only whether the owner's client is set — never the values.
if grep -Eq '^STREAM_GOOGLE_CLIENT_ID=.+' "$ENV_FILE" && grep -Eq '^STREAM_GOOGLE_CLIENT_SECRET=.+' "$ENV_FILE"; then echo "Google: client set"; else echo "Google: not set up (deploy/GOOGLE.md)"; fi
chmod 600 "$ENV_FILE"
ln -sfn "$ENV_FILE" "$APP/deploy/.env"   # compose reads variables from the project directory

for P in "$PORT" "$TASKS_PORT"; do
  if ss -ltn "sport = :$P" | grep -q LISTEN && ! docker port stream-stream-1 2>/dev/null | grep -q ":$P\$"; then
    echo "Port $P is already used by another service"; exit 1
  fi
done

cd "$APP/deploy"
docker compose build --quiet
docker compose up -d --remove-orphans

install -m 644 stream-backup.service stream-backup.timer /etc/systemd/system/
systemctl daemon-reload
systemctl enable --now stream-backup.timer >/dev/null

for _ in $(seq 1 20); do
  curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1 && { echo "Stream is up on 127.0.0.1:$PORT"; break; }
  sleep 1
done
curl -fsS "http://127.0.0.1:$PORT/healthz" >/dev/null || { docker compose logs --tail 50; exit 1; }
curl -fsS "http://127.0.0.1:$TASKS_PORT/healthz" >/dev/null && echo "Tasks app is up on 127.0.0.1:$TASKS_PORT" || { docker compose logs --tail 50; exit 1; }

# Agent desktop (deploy/DESKTOP.md): updated with the code once it exists — created by hand the first time, since
# it needs the owner's QR login. Only STREAM_VIBER_TOKEN is passed to it; nothing changes if the image did not.
# Recreating it restarts Viber and its bridge (a minute offline, a re-sync): not on every deploy of the Stream code
# (owner, 2026-12-02: the lists changed after each deploy) — only when something under deploy/desktop changed.
if docker ps -a --format '{{.Names}}' | grep -q '^agent-desktop$'; then
  if [ -z "${STREAM_INSTALL_PREV:-}" ] || ! git -C "$APP" diff --quiet "$STREAM_INSTALL_PREV" HEAD -- deploy/desktop 2>/dev/null; then
    docker compose -f "$APP/deploy/desktop/compose.yml" --env-file "$ENV_FILE" up -d --build --quiet-pull 2>&1 | tail -1
  else
    echo "Agent desktop: unchanged, not restarted"
  fi
fi

# Public HTTPS: one ingress rule per address in the existing locally managed tunnel (backup kept, validated first).
CFG=/etc/cloudflared/config.yml
HOSTNAME_PUBLIC="${STREAM_HOST:-stream.sekond.pl}"
HOSTNAME_TASKS="${STREAM_TASKS_HOST:-tasks.sekond.pl}"
TUNNEL_CHANGED=0
publish() { # <hostname> <port>
  if [ ! -f "$CFG" ] || grep -q "hostname: $1" "$CFG"; then return 0; fi
  cp -p "$CFG" "$CFG.bak-$(date +%Y%m%d%H%M%S)-$2"
  awk -v h="$1" -v p="$2" '
    /^[[:space:]]*- service: http_status:404/ && !done { print "  - hostname: " h; print "    service: http://127.0.0.1:" p; print ""; done=1 }
    { print }' "$CFG" > "$CFG.new"
  cloudflared tunnel ingress validate --config "$CFG.new" >/dev/null
  cat "$CFG.new" > "$CFG" && rm "$CFG.new"   # keep owner and mode of the original file
  TUNNEL_ID=$(awk '/^tunnel:/ {print $2}' "$CFG")
  cloudflared tunnel --origincert /etc/cloudflared/cert.pem route dns "$TUNNEL_ID" "$1" \
    || echo "DNS record for $1 not created (may already exist) - check in Cloudflare"
  TUNNEL_CHANGED=1
  echo "Tunnel: $1 -> http://127.0.0.1:$2"
}
publish "$HOSTNAME_PUBLIC" "$PORT"
publish "$HOSTNAME_TASKS" "$TASKS_PORT"
# A restart breaks the tunnel's other addresses for a few seconds: only when a rule was added.
if [ "$TUNNEL_CHANGED" = 1 ]; then systemctl restart cloudflared; fi

sleep 3
for H in "$HOSTNAME_PUBLIC" "$HOSTNAME_TASKS"; do
  curl -fsS "https://$H/healthz" >/dev/null 2>&1 && echo "OK: https://$H" || echo "https://$H not answering yet - DNS may need a minute"
done
