#!/bin/sh
# Generates the mosquitto password file and ACL at container start, then
# starts the broker via the image's own entrypoint.
#
# Environment:
#   MQTT_BACKEND_USERNAME  backend user (default: backend-service)
#   MQTT_BACKEND_PASSWORD  backend password (required)
#   MQTT_VEHICLE_USERS     optional "vehicleId:password,vehicleId2:password2"
# Optional pre-hashed entries (e.g. from setup-mqtt-auth.sh) are read from
# /mosquitto/extra/password.txt when that file exists.
set -e

AUTH_DIR=/mosquitto/auth
PASSWD_FILE="$AUTH_DIR/password.txt"
ACL_SRC=/mosquitto/extra/acl.txt
ACL_FILE="$AUTH_DIR/acl.txt"
BACKEND_USER="${MQTT_BACKEND_USERNAME:-backend-service}"

if [ -z "$MQTT_BACKEND_PASSWORD" ]; then
  echo "[mosquitto-entrypoint] MQTT_BACKEND_PASSWORD is not set" >&2
  exit 1
fi

mkdir -p "$AUTH_DIR"

if [ -f /mosquitto/extra/password.txt ] && [ -s /mosquitto/extra/password.txt ]; then
  cp /mosquitto/extra/password.txt "$PASSWD_FILE"
  mosquitto_passwd -b "$PASSWD_FILE" "$BACKEND_USER" "$MQTT_BACKEND_PASSWORD"
else
  rm -f "$PASSWD_FILE"
  mosquitto_passwd -c -b "$PASSWD_FILE" "$BACKEND_USER" "$MQTT_BACKEND_PASSWORD"
fi

if [ -n "$MQTT_VEHICLE_USERS" ]; then
  echo "$MQTT_VEHICLE_USERS" | tr ',' '\n' | while IFS=: read -r vuser vpass; do
    if [ -n "$vuser" ] && [ -n "$vpass" ]; then
      mosquitto_passwd -b "$PASSWD_FILE" "$vuser" "$vpass"
    fi
  done
fi

sed "s/^user backend-service\$/user $BACKEND_USER/" "$ACL_SRC" > "$ACL_FILE"

chown -R mosquitto:mosquitto "$AUTH_DIR" 2>/dev/null || true
chmod 700 "$AUTH_DIR"
chmod 600 "$PASSWD_FILE" "$ACL_FILE"

echo "[mosquitto-entrypoint] credentials generated for '$BACKEND_USER'"
exec /docker-entrypoint.sh "$@"
