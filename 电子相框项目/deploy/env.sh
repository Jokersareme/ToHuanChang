#!/usr/bin/env bash
# 电子相框网络与路径环境变量脚本
# 用法（推荐 source，使当前终端也能拿到变量）：
#   source deploy/env.sh
#   source deploy/env.sh --ip 192.168.1.50 --port 7100
#   source deploy/env.sh --public-url "https://frame.example.com"
# 也可先 export 再 source（注意不要用 VAR=x source 的内联前缀写法，Bash 会在 source 后还原该变量）：
#   export FRAME_LAN_IP=192.168.1.50; source deploy/env.sh
# 默认同时把地址类变量写入 app/.env（systemd 服务读的是 .env，不会自动继承终端 export）：
#   不想改 .env 时：--no-write 或先 export FRAME_WRITE_ENV=0
#   指定 .env 路径：--env-file /path/to/.env 或先 export FRAME_ENV_FILE=...
#   写完顺便重启相框服务：--restart 或先 export FRAME_RESTART_SERVICES=1

_FRAME_ENV_MARKER="# --- managed by deploy/env.sh (network/url settings) ---"
_FRAME_ENV_SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"

while [ $# -gt 0 ]; do
  case "$1" in
    --ip) FRAME_LAN_IP="$2"; shift 2 ;;
    --port) FRAME_PORT="$2"; shift 2 ;;
    --host) FRAME_HOST="$2"; shift 2 ;;
    --public-url) FRAME_PUBLIC_URL="$2"; shift 2 ;;
    --upload-url) FRAME_UPLOAD_URL="$2"; shift 2 ;;
    --display-url) FRAME_DISPLAY_URL="$2"; shift 2 ;;
    --env-file) FRAME_ENV_FILE="$2"; shift 2 ;;
    --no-write) FRAME_WRITE_ENV=0; shift 1 ;;
    --restart) FRAME_RESTART_SERVICES=1; shift 1 ;;
    *) printf '[env.sh] 忽略未知参数：%s\n' "$1" >&2; shift 1 ;;
  esac
done

_detect_lan_ip() {
  local ip_addr="" cand=""
  if command -v ip >/dev/null 2>&1; then
    cand="$(ip -4 route get 1.1.1.1 2>/dev/null | awk '{for (i=1;i<=NF;i++) if ($i=="src") {print $(i+1); exit}}' | head -n 1)"
    [[ "$cand" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && ip_addr="$cand"
  fi
  if [ -z "$ip_addr" ] && command -v hostname >/dev/null 2>&1; then
    cand="$(hostname -I 2>/dev/null | awk '{for (i=1;i<=NF;i++) if ($i !~ /^127\./) {print $i; exit}}')"
    [[ "$cand" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && ip_addr="$cand"
  fi
  if [ -z "$ip_addr" ] && [ "$(uname -s 2>/dev/null)" = "Darwin" ] && command -v ipconfig >/dev/null 2>&1; then
    cand="$(ipconfig getifaddr en0 2>/dev/null || true)"
    [[ "$cand" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && ip_addr="$cand"
  fi
  if [ -z "$ip_addr" ] && command -v node >/dev/null 2>&1; then
    cand="$(node -e 'const os=require("node:os");for(const list of Object.values(os.networkInterfaces()))for(const i of list||[])if(i.family==="IPv4"&&!i.internal){console.log(i.address);process.exit(0)}' 2>/dev/null || true)"
    [[ "$cand" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]] && ip_addr="$cand"
  fi
  printf '%s' "${ip_addr:-127.0.0.1}"
}

FRAME_USER="${FRAME_USER:-$(id -un 2>/dev/null || echo pi)}"
_FRAME_HOME="${HOME:-/home/$FRAME_USER}"
if [ "$(id -un 2>/dev/null || true)" != "$FRAME_USER" ] && [ -d "/home/$FRAME_USER" ]; then
  _FRAME_HOME="/home/$FRAME_USER"
fi
FRAME_DIR="${FRAME_DIR:-${_FRAME_HOME}/photo-frame}"

if [ -z "${FRAME_PORT:-}" ] || [ "${FRAME_PORT}" = "${_FRAME_ENV_PREV_PORT:-}" ]; then
  FRAME_PORT="${PORT:-7100}"
fi
if [ -z "${FRAME_HOST:-}" ] || [ "${FRAME_HOST}" = "${_FRAME_ENV_PREV_HOST:-}" ]; then
  FRAME_HOST="${HOST:-0.0.0.0}"
fi
if [ -z "${FRAME_LAN_IP:-}" ]; then
  FRAME_LAN_IP="$(_detect_lan_ip)"
fi

# 若上一次 source 自动生成的值仍留在环境变量里，本次按新 IP/端口重新推导；
# 若调用者显式指定了与上次不同的值，则尊重显式覆盖。
if [ -z "${FRAME_PUBLIC_URL:-}" ] || [ "${FRAME_PUBLIC_URL}" = "${_FRAME_ENV_PREV_PUBLIC_URL:-}" ]; then
  FRAME_PUBLIC_URL="http://${FRAME_LAN_IP}:${FRAME_PORT}"
fi
FRAME_PUBLIC_URL="${FRAME_PUBLIC_URL%/}"

if [ -z "${FRAME_UPLOAD_URL:-}" ] || [ "${FRAME_UPLOAD_URL}" = "${_FRAME_ENV_PREV_UPLOAD_URL:-}" ]; then
  FRAME_UPLOAD_URL="${FRAME_PUBLIC_URL}/upload"
fi
FRAME_UPLOAD_URL="${FRAME_UPLOAD_URL%/}"

FRAME_DISPLAY_URL="${FRAME_DISPLAY_URL:-http://127.0.0.1:${FRAME_PORT}/display}"
FRAME_VNC_PORT="${FRAME_VNC_PORT:-5901}"
FRAME_VNC_ADDRESS="${FRAME_LAN_IP}:${FRAME_VNC_PORT}"

PORT="$FRAME_PORT"
HOST="$FRAME_HOST"

export FRAME_USER FRAME_DIR FRAME_LAN_IP FRAME_PORT FRAME_HOST PORT HOST
export FRAME_PUBLIC_URL FRAME_UPLOAD_URL FRAME_DISPLAY_URL FRAME_VNC_PORT FRAME_VNC_ADDRESS

_FRAME_ENV_PREV_PUBLIC_URL="$FRAME_PUBLIC_URL"
_FRAME_ENV_PREV_UPLOAD_URL="$FRAME_UPLOAD_URL"
_FRAME_ENV_PREV_PORT="$FRAME_PORT"
_FRAME_ENV_PREV_HOST="$FRAME_HOST"

if [ "${FRAME_WRITE_ENV:-1}" = "1" ]; then
  FRAME_ENV_FILE="${FRAME_ENV_FILE:-${FRAME_DIR}/app/.env}"
  _env_dir="$(dirname "$FRAME_ENV_FILE")"
  if [ -d "$_env_dir" ]; then
    _env_tmp="${FRAME_ENV_FILE}.tmp.$$"
    if [ -f "$FRAME_ENV_FILE" ]; then
      grep -v -F "$_FRAME_ENV_MARKER" "$FRAME_ENV_FILE" 2>/dev/null | grep -v -E "^(export )?(HOST|PORT|FRAME_PUBLIC_URL|FRAME_UPLOAD_URL|FRAME_DISPLAY_URL)=" > "$_env_tmp" || true
      _env_trimmed="${_env_tmp}.clean"
      awk 'NF { for (i = 0; i < pending; i++) print ""; pending = 0; print; next } { pending++ }' "$_env_tmp" > "$_env_trimmed" && mv -f "$_env_trimmed" "$_env_tmp"
    else
      printf 'PICFRAME_URL=\n' > "$_env_tmp"
    fi
    {
      [ -s "$_env_tmp" ] && printf '\n'
      printf '%s\n' "$_FRAME_ENV_MARKER"
      printf 'HOST=%s\n' "$HOST"
      printf 'PORT=%s\n' "$PORT"
      printf 'FRAME_PUBLIC_URL=%s\n' "$FRAME_PUBLIC_URL"
      printf 'FRAME_UPLOAD_URL=%s\n' "$FRAME_UPLOAD_URL"
      printf 'FRAME_DISPLAY_URL=%s\n' "$FRAME_DISPLAY_URL"
    } >> "$_env_tmp"
    mv -f "$_env_tmp" "$FRAME_ENV_FILE"
    chmod 600 "$FRAME_ENV_FILE" 2>/dev/null || true
  else
    printf '[env.sh] 提示：未找到目录 %s，仅导出当前终端环境变量，未写入 .env\n' "$_env_dir" >&2
  fi
fi

if [ "${FRAME_RESTART_SERVICES:-0}" = "1" ]; then
  if command -v systemctl >/dev/null 2>&1; then
    sudo systemctl daemon-reload
    sudo systemctl restart "photo-frame@${FRAME_USER}"
    if systemctl cat "photo-frame-kiosk@${FRAME_USER}.service" >/dev/null 2>&1; then
      sudo systemctl restart "photo-frame-kiosk@${FRAME_USER}"
    fi
    if systemctl is-active --quiet photo-frame-vnc-browser.service 2>/dev/null; then
      sudo systemctl restart photo-frame-vnc-browser.service
    fi
  fi
fi

printf '相框环境变量已就绪：\n'
printf '  局域网 IP        FRAME_LAN_IP=%s\n' "$FRAME_LAN_IP"
printf '  监听地址/端口    HOST=%s PORT=%s\n' "$HOST" "$PORT"
printf '  对外访问地址     FRAME_PUBLIC_URL=%s\n' "$FRAME_PUBLIC_URL"
printf '  扫码上传地址     FRAME_UPLOAD_URL=%s\n' "$FRAME_UPLOAD_URL"
printf '  本机全屏页地址   FRAME_DISPLAY_URL=%s\n' "$FRAME_DISPLAY_URL"
printf '  远程 VNC 预览    %s（密码见本机 x11vnc 服务配置）\n' "$FRAME_VNC_ADDRESS"
if [ "${FRAME_WRITE_ENV:-1}" = "1" ] && [ -n "${FRAME_ENV_FILE:-}" ]; then
  printf '  已同步写入 .env  %s\n' "$FRAME_ENV_FILE"
fi
if [ "${FRAME_WRITE_ENV:-1}" = "1" ] && [ "${FRAME_RESTART_SERVICES:-0}" != "1" ]; then
  printf '提示：已写入 .env 的服务配置需重启生效：sudo systemctl restart photo-frame@%s（Kiosk 已部署则一起重启 photo-frame-kiosk@%s）\n' "$FRAME_USER" "$FRAME_USER"
fi

unset _FRAME_HOME _env_dir _env_tmp _env_trimmed
