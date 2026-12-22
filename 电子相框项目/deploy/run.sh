#!/usr/bin/env bash
# 电子相框一键运行脚本（不安装 systemd 服务，直接在当前终端或后台运行）
# 适用：开发调试、临时验证、备用端口试运行，或在 Windows Git Bash / 树莓派上直接启动。
# 用法：
#   bash deploy/run.sh                       # 前台运行生产模式（读取环境变量与 app/.env，不改 .env）
#   bash deploy/run.sh --port 7101           # 临时换端口运行
#   bash deploy/run.sh --daemon              # 后台运行
#   bash deploy/run.sh --status              # 查看后台运行状态
#   bash deploy/run.sh --stop                # 停止后台运行
#   bash deploy/run.sh --kiosk               # 启动后端并在本机 DISPLAY 打开 Chromium 全屏窗口
if [ "${BASH_SOURCE[0]}" != "$0" ]; then
  printf '[run] 请直接运行，不要 source：bash deploy/run.sh\n' >&2
  return 1 2>/dev/null || exit 1
fi
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." >/dev/null 2>&1 && pwd)"
APP_DIR="${PROJECT_ROOT}/app"
RUN_DIR="$APP_DIR/data/.run"
PID_FILE="$RUN_DIR/server.pid"
BROWSER_PID_FILE="$RUN_DIR/browser.pid"
LOG_FILE="$RUN_DIR/run.log"

DAEMON=0
ACTION="start"
DEV_MODE=0
BROWSER_MODE="none"
WRITE_ENV=0
PORT_ARG=""
IP_ARG=""
HOST_ARG=""
PUBLIC_URL_ARG=""
UPLOAD_URL_ARG=""

usage() {
  cat <<'EOF'
电子相框一键运行（免安装系统服务，直接启动）

用法：bash deploy/run.sh [选项]

  （默认）                 前台启动生产后端（Ctrl+C 停止；source env.sh 导出变量，默认不改 app/.env）
  --daemon                 后台运行（优先用 systemd --user 托管以脱离 SSH 会话，日志用 journalctl --user 查看）
  --stop                   停止由 --daemon / 前台脚本记录的后端与本机浏览器进程
  --status                 查看运行状态与端口健康情况
  --port <端口>            临时指定端口（覆盖 .env，默认 7100）
  --ip <IP>                临时指定局域网 IP（影响本次导出的二维码地址变量）
  --host <监听地址>        临时指定监听地址（默认 0.0.0.0）
  --public-url <URL>       临时指定对外公开地址
  --upload-url <URL>       临时指定扫码上传完整地址
  --write-env              同时把本次网络变量写入 app/.env（默认只写进程环境，不改 .env）
  --kiosk                  后端就绪后在本机 DISPLAY 打开 Chromium kiosk 全屏页
  --window                 后端就绪后在本机 DISPLAY 打开普通 Chromium 窗口
  --dev                    使用 Vite 开发模式运行后端（需 Node >= 20.19 及 devDependencies）
  -h, --help               显示帮助

提示：若已用 deploy/deploy.sh 安装 systemd 服务占用 7100 端口，调试时请加 --port 指定其他端口，
      或先执行 sudo systemctl stop photo-frame@<用户>。
EOF
}

require_value() {
  if [ $# -lt 2 ] || [ -z "${2:-}" ]; then
    printf '[run] 参数 %s 需要一个值\n' "$1" >&2
    exit 2
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --daemon) DAEMON=1; shift ;;
    --stop) ACTION="stop"; shift ;;
    --status) ACTION="status"; shift ;;
    --kiosk) BROWSER_MODE="kiosk"; shift ;;
    --window) BROWSER_MODE="window"; shift ;;
    --dev) DEV_MODE=1; shift ;;
    --write-env) WRITE_ENV=1; shift ;;
    --port) require_value "$@"; PORT_ARG="$2"; shift 2 ;;
    --ip) require_value "$@"; IP_ARG="$2"; shift 2 ;;
    --host) require_value "$@"; HOST_ARG="$2"; shift 2 ;;
    --public-url) require_value "$@"; PUBLIC_URL_ARG="$2"; shift 2 ;;
    --upload-url) require_value "$@"; UPLOAD_URL_ARG="$2"; shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) printf '[run] 未知参数：%s（--help 查看帮助）\n' "$1" >&2; exit 2 ;;
  esac
done

command -v node >/dev/null 2>&1 || { printf '[run] 未找到 node，请先安装 Node.js\n' >&2; exit 1; }

pid_running() {
  local pid="${1:-}"
  [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

pid_matches() {
  local pid="$1" pattern="$2" cmdline
  pid_running "$pid" || return 1
  if [ -r "/proc/$pid/cmdline" ]; then
    cmdline="$(tr '\0' ' ' < "/proc/$pid/cmdline" 2>/dev/null || true)"
    [[ "$cmdline" == *"$pattern"* ]]
  else
    return 0
  fi
}

stop_pid_file() {
  local file="$1" pattern="$2" label="$3"
  [ -f "$file" ] || return 0
  local pid
  pid="$(cat "$file" 2>/dev/null || true)"
  if pid_matches "$pid" "$pattern"; then
    printf '[run] 停止 %s（PID %s）\n' "$label" "$pid"
    kill "$pid" 2>/dev/null || true
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      pid_running "$pid" || break
      sleep 0.5
    done
    if pid_running "$pid"; then
      kill -9 "$pid" 2>/dev/null || true
    fi
  fi
  rm -f "$file"
}

RUN_UNIT="photo-frame-run.service"

user_systemd_available() {
  [ "$(uname -s)" = "Linux" ] || return 1
  command -v systemctl >/dev/null 2>&1 || return 1
  command -v systemd-run >/dev/null 2>&1 || return 1
  if [ -z "${XDG_RUNTIME_DIR:-}" ] && [ -d "/run/user/$(id -u)" ]; then
    export XDG_RUNTIME_DIR="/run/user/$(id -u)"
  fi
  [ -n "${XDG_RUNTIME_DIR:-}" ] && [ -S "$XDG_RUNTIME_DIR/bus" ] || return 1
  export DBUS_SESSION_BUS_ADDRESS="${DBUS_SESSION_BUS_ADDRESS:-unix:path=$XDG_RUNTIME_DIR/bus}"
  systemctl --user show-environment >/dev/null 2>&1
}

if [ "$ACTION" = "stop" ]; then
  if user_systemd_available && systemctl --user is-active --quiet "$RUN_UNIT" 2>/dev/null; then
    printf '[run] 停止后台后端服务 %s\n' "$RUN_UNIT"
    systemctl --user stop "$RUN_UNIT" 2>/dev/null || true
  fi
  stop_pid_file "$BROWSER_PID_FILE" "chromium" "本机浏览器"
  stop_pid_file "$PID_FILE" "server/index.mjs" "相框后端"
  exit 0
fi

if [ "$ACTION" = "status" ]; then
  PORT_EFFECTIVE="${PORT_ARG:-${PORT:-}}"
  if [ -f "$APP_DIR/.env" ] && [ -z "$PORT_EFFECTIVE" ]; then
    PORT_EFFECTIVE="$(grep -E '^PORT=' "$APP_DIR/.env" | tail -n 1 | cut -d= -f2 | tr -d "\"' " || true)"
  fi
  PORT_EFFECTIVE="${PORT_EFFECTIVE:-7100}"
  UNIT_PID=""
  if user_systemd_available && systemctl --user is-active --quiet "$RUN_UNIT" 2>/dev/null; then
    UNIT_PID="$(systemctl --user show -p MainPID --value "$RUN_UNIT" 2>/dev/null || true)"
  fi
  if [ -n "$UNIT_PID" ] && [ "$UNIT_PID" != "0" ]; then
    printf '[run] 后台后端运行中（%s）：PID %s\n' "$RUN_UNIT" "$UNIT_PID"
  elif pid_matches "$(cat "$PID_FILE" 2>/dev/null || true)" "server/index.mjs"; then
    printf '[run] 后台后端运行中：PID %s\n' "$(cat "$PID_FILE")"
  else
    printf '[run] 未发现由 run.sh 管理的后台后端进程\n'
  fi
  if node -e "fetch('http://127.0.0.1:${PORT_EFFECTIVE}/api/health').then(()=>process.exit(0)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    printf '[run] 端口 %s 健康检查正常\n' "$PORT_EFFECTIVE"
  else
    printf '[run] 端口 %s 未检测到可访问的相框服务\n' "$PORT_EFFECTIVE"
  fi
  exit 0
fi

if ! command -v npm >/dev/null 2>&1; then
  printf '[run] 未找到 npm\n' >&2
  exit 1
fi

if ! (cd "$APP_DIR" && node -e "import('sharp').then(()=>process.exit(0)).catch(()=>process.exit(1))") 2>/dev/null; then
  printf '[run] 安装生产依赖（npm install --omit=dev）...\n'
  (cd "$APP_DIR" && npm install --omit=dev --no-audit --no-fund --no-progress --loglevel=error)
fi
(cd "$APP_DIR" && node -e "import('sharp').then(()=>process.exit(0)).catch(()=>process.exit(1))") \
  || { printf '[run] sharp 无法加载，请在目标机器本机执行 cd app && npm install --omit=dev\n' >&2; exit 1; }

if [ "$DEV_MODE" = "0" ] && [ ! -f "$APP_DIR/dist/index.html" ]; then
  printf '[run] 未找到 %s/dist/index.html，请先在电脑端 cd app && npm run build 后拷入，或使用 --dev 模式\n' "$APP_DIR" >&2
  exit 1
fi

# 导出到当前进程环境，让 dotenv 以导出的 PORT/HOST/FRAME_* 为准（dotenv 默认不覆盖已有环境变量）
if [ -z "$PORT_ARG" ] && [ -z "${PORT:-}" ] && [ -f "$APP_DIR/.env" ]; then
  ENV_PORT_FROM_FILE="$(grep -E '^PORT=' "$APP_DIR/.env" | tail -n 1 | cut -d= -f2 | tr -d "\"' " || true)"
  [ -n "$ENV_PORT_FROM_FILE" ] && export PORT="$ENV_PORT_FROM_FILE"
fi
export FRAME_WRITE_ENV="$WRITE_ENV"
ENV_ARGS=(--no-write)
[ "$WRITE_ENV" = "1" ] && ENV_ARGS=(--env-file "$APP_DIR/.env")
[ -n "$IP_ARG" ] && ENV_ARGS+=(--ip "$IP_ARG")
[ -n "$PORT_ARG" ] && ENV_ARGS+=(--port "$PORT_ARG")
[ -n "$HOST_ARG" ] && ENV_ARGS+=(--host "$HOST_ARG")
[ -n "$PUBLIC_URL_ARG" ] && ENV_ARGS+=(--public-url "$PUBLIC_URL_ARG")
[ -n "$UPLOAD_URL_ARG" ] && ENV_ARGS+=(--upload-url "$UPLOAD_URL_ARG")

# shellcheck disable=SC1091
source "$SCRIPT_DIR/env.sh" "${ENV_ARGS[@]}"

if pid_matches "$(cat "$PID_FILE" 2>/dev/null || true)" "server/index.mjs" || { user_systemd_available && systemctl --user is-active --quiet "$RUN_UNIT" 2>/dev/null; }; then
  printf '[run] 已有由 run.sh 启动的后端在运行，如需更换参数请先 bash deploy/run.sh --stop\n' >&2
  exit 1
fi
rm -f "$PID_FILE"

# 提前检测目标端口是否已被其他服务占用，给出清晰提示
if node -e "const net=require('node:net');const s=net.connect({port:Number(process.argv[1]),host:'127.0.0.1'},()=>{s.end();process.exit(0)});s.on('error',()=>process.exit(1));setTimeout(()=>process.exit(1),1000)" "$PORT" >/dev/null 2>&1; then
  printf '[run] 127.0.0.1:%s 已被其他服务占用（若 systemd 相框服务正在运行，请加 --port 换端口或先 sudo systemctl stop photo-frame@%s）\n' "$PORT" "$(id -un)" >&2
  exit 1
fi

if [ "$BROWSER_MODE" != "none" ] && [ -z "${DISPLAY:-}" ]; then
  if [ -S /tmp/.X11-unix/X99 ]; then
    export DISPLAY=:99
  else
    export DISPLAY=:0
  fi
fi

start_browser() {
  local chromium_bin
  chromium_bin="$(command -v chromium 2>/dev/null || command -v chromium-browser 2>/dev/null || true)"
  if [ -z "$chromium_bin" ]; then
    printf '[run] 未找到 chromium / chromium-browser，跳过浏览器窗口启动\n' >&2
    return 0
  fi
  local url="http://127.0.0.1:${PORT}/display"
  local args=(--no-first-run --noerrdialogs --disable-infobars --disable-session-crashed-bubble --disable-features=Translate --autoplay-policy=no-user-gesture-required --disk-cache-size=8388608)
  if [ "$BROWSER_MODE" = "kiosk" ]; then
    args+=(--kiosk)
  fi
  args+=(--touch-events=enabled --overscroll-history-navigation=0 "$url")
  printf '[run] 打开浏览器窗口（DISPLAY=%s）：%s\n' "${DISPLAY:-}" "$url"
  (nohup "$chromium_bin" "${args[@]}" > "$RUN_DIR/browser.log" 2>&1 & echo $! > "$BROWSER_PID_FILE")
}

wait_health() {
  for _ in $(seq 1 60); do
    if node -e "fetch('http://127.0.0.1:${PORT}/api/health').then(()=>process.exit(0)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
      return 0
    fi
    sleep 1
  done
  return 1
}

mkdir -p "$RUN_DIR"

if [ "$DAEMON" = "1" ]; then
  SERVER_ARGS=(server/index.mjs)
  [ "$DEV_MODE" = "0" ] && SERVER_ARGS+=(--production)
  DAEMON_LOG_HINT=""
  USED_USER_SYSTEMD=0

  if user_systemd_available; then
    USED_USER_SYSTEMD=1
    SYS_ENV=("--setenv=PORT=$PORT" "--setenv=HOST=$HOST")
    for key in FRAME_PUBLIC_URL FRAME_UPLOAD_URL FRAME_DISPLAY_URL DATA_DIR PHOTO_STORAGE_DIR APP_USER APP_PASSWORD MAX_UPLOAD_MB MAX_FILE_UPLOAD_MB PICFRAME_URL; do
      val="${!key:-}"
      [ -n "$val" ] && SYS_ENV+=("--setenv=${key}=${val}")
    done
    systemctl --user reset-failed "$RUN_UNIT" >/dev/null 2>&1 || true
    systemd-run --user --unit="$RUN_UNIT" --collect --working-directory="$APP_DIR" "${SYS_ENV[@]}" "$(command -v node)" "${SERVER_ARGS[@]}" >/dev/null
    DAEMON_LOG_HINT="journalctl --user -u $RUN_UNIT -f"
  else
    (
      cd "$APP_DIR"
      if command -v setsid >/dev/null 2>&1; then
        setsid nohup node "${SERVER_ARGS[@]}" </dev/null >> "$LOG_FILE" 2>&1 &
      else
        nohup node "${SERVER_ARGS[@]}" </dev/null >> "$LOG_FILE" 2>&1 &
      fi
      echo $! > "$PID_FILE"
    )
    DAEMON_LOG_HINT="$LOG_FILE"
  fi

  if ! wait_health; then
    printf '[run] 后端 60 秒内未就绪\n' >&2
    if [ -s "$LOG_FILE" ]; then tail -n 30 "$LOG_FILE" >&2 || true; fi
    if command -v journalctl >/dev/null 2>&1; then journalctl --user -u "$RUN_UNIT" -n 30 --no-pager >&2 2>/dev/null || true; fi
    if [ "$USED_USER_SYSTEMD" = "1" ]; then
      systemctl --user stop "$RUN_UNIT" >/dev/null 2>&1 || true
    fi
    stop_pid_file "$PID_FILE" "server/index.mjs" "相框后端"
    exit 1
  fi
  if [ "$BROWSER_MODE" != "none" ]; then
    start_browser
  fi
  RUN_PID="$(cat "$PID_FILE" 2>/dev/null || true)"
  if [ -z "$RUN_PID" ] && command -v systemctl >/dev/null 2>&1; then
    RUN_PID="$(systemctl --user show -p MainPID --value "$RUN_UNIT" 2>/dev/null || true)"
  fi
  printf '\n[run] 后台启动成功（PID %s，关闭终端/SSH 后仍保持运行）\n' "$RUN_PID"
  printf '  管理后台：    http://%s:%s/\n' "${FRAME_LAN_IP}" "$PORT"
  printf '  全屏展示页：  http://127.0.0.1:%s/display\n' "$PORT"
  printf '  查看日志：    %s\n' "$DAEMON_LOG_HINT"
  printf '  停止命令：    bash deploy/run.sh --stop\n\n'
  exit 0
fi

printf '[run] 前台启动相框（Ctrl+C 退出）...\n'
cd "$APP_DIR"
cleanup_fg() {
  if [ -f "$BROWSER_PID_FILE" ]; then
    local bpid
    bpid="$(cat "$BROWSER_PID_FILE" 2>/dev/null || true)"
    if pid_matches "$bpid" "chromium"; then
      kill "$bpid" 2>/dev/null || true
    fi
    rm -f "$BROWSER_PID_FILE"
  fi
  rm -f "$PID_FILE"
}
trap cleanup_fg EXIT INT TERM

if [ "$DEV_MODE" = "1" ]; then
  node server/index.mjs &
else
  node server/index.mjs --production &
fi
SERVER_PID=$!
echo "$SERVER_PID" > "$PID_FILE"

if [ "$BROWSER_MODE" != "none" ]; then
  if wait_health; then
    start_browser
  else
    printf '[run] 后端启动超时，正在退出\n' >&2
    kill "$SERVER_PID" 2>/dev/null || true
  fi
fi

wait "$SERVER_PID" || true
