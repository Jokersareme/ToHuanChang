#!/usr/bin/env bash
# 电子相框一键部署脚本（在目标树莓派本机运行）
# 安装依赖、准备前端产物与生产依赖、生成 .env、安装并启动 systemd 开机自启服务。
# 用法：
#   bash deploy/deploy.sh
#   bash deploy/deploy.sh --with-vnc                  # 无显示器，同时部署 5901 端口 VNC 预览
#   bash deploy/deploy.sh --no-kiosk --with-vnc       # 纯远程预览，不启动物理屏 Kiosk
#   bash deploy/deploy.sh --ip 192.168.1.50 --port 7100
if [ "${BASH_SOURCE[0]}" != "$0" ]; then
  printf '[deploy] 请直接运行，不要 source：bash deploy/deploy.sh\n' >&2
  return 1 2>/dev/null || exit 1
fi
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." >/dev/null 2>&1 && pwd)"
APP_DIR="${PROJECT_ROOT}/app"

TARGET_USER="${FRAME_USER:-}"
PORT_ARG=""
IP_ARG=""
HOST_ARG=""
PUBLIC_URL_ARG=""
UPLOAD_URL_ARG=""
DISPLAY_URL_ARG=""
KIOSK_ENABLED=1
WITH_VNC=0
NO_VNC=0
WITH_BUTTONS=0
BUILD_ON_DEVICE=0
SKIP_APT=0
VNC_PORT="${FRAME_VNC_PORT:-5901}"
VNC_PASSWORD="${FRAME_VNC_PASSWORD:-123456}"

usage() {
  cat <<'EOF'
电子相框一键部署（在树莓派本机运行，需要 Linux + systemd）

用法：bash deploy/deploy.sh [选项]

网络与环境变量（透传给 deploy/env.sh，写入 app/.env）：
  --ip <IP>                指定相框局域网 IP（默认自动探测）
  --port <端口>            指定后端端口（默认 7100）
  --host <监听地址>        指定监听地址（默认 0.0.0.0）
  --public-url <URL>       指定对外访问地址（影响二维码）
  --upload-url <URL>       指定扫码上传完整地址
  --display-url <URL>      指定本机全屏页地址（默认 http://127.0.0.1:<port>/display）

部署形态：
  --user <用户名>          运行服务的 Linux 用户（默认 sudo 前的用户或当前用户）
  --no-kiosk               不部署物理屏 cage 全屏；若已启用则自动停用
  --with-vnc               同时部署无显示器 VNC 预览（Xvfb :99 + Chromium + x11vnc，默认 5901 端口）
  --no-vnc                 停用并禁用 VNC 预览服务（接物理 HDMI 屏后可用）
  --vnc-port <端口>        VNC 端口（默认 5901 或环境变量 FRAME_VNC_PORT）
  --vnc-password <密码>    VNC 连接密码（默认 123456 或环境变量 FRAME_VNC_PASSWORD，仅限可信局域网）
  --with-buttons           同时部署 GPIO 三按键服务（自动安装 python3-gpiozero）
  --build                  在板子上本地构建前端 dist（需 Node >= 20.19 与完整 devDependencies）
  --skip-apt               跳过 apt 安装系统依赖（假设依赖已就绪）
  -h, --help               显示帮助

示例：
  bash deploy/deploy.sh --with-vnc                  # Pi 4 无显示器验证
  bash deploy/deploy.sh --ip 192.168.1.50           # 指定 IP 部署（默认含物理屏 Kiosk）
  bash deploy/deploy.sh --no-kiosk --with-vnc       # 只跑后端 + VNC 预览
EOF
}

require_value() {
  if [ $# -lt 2 ] || [ -z "${2:-}" ]; then
    printf '[deploy] 参数 %s 需要一个值\n' "$1" >&2
    exit 2
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --ip) require_value "$@"; IP_ARG="$2"; shift 2 ;;
    --port) require_value "$@"; PORT_ARG="$2"; shift 2 ;;
    --host) require_value "$@"; HOST_ARG="$2"; shift 2 ;;
    --public-url) require_value "$@"; PUBLIC_URL_ARG="$2"; shift 2 ;;
    --upload-url) require_value "$@"; UPLOAD_URL_ARG="$2"; shift 2 ;;
    --display-url) require_value "$@"; DISPLAY_URL_ARG="$2"; shift 2 ;;
    --user) require_value "$@"; TARGET_USER="$2"; shift 2 ;;
    --vnc-port) require_value "$@"; VNC_PORT="$2"; shift 2 ;;
    --vnc-password) require_value "$@"; VNC_PASSWORD="$2"; shift 2 ;;
    --no-kiosk) KIOSK_ENABLED=0; shift ;;
    --with-vnc) WITH_VNC=1; NO_VNC=0; shift ;;
    --no-vnc) NO_VNC=1; WITH_VNC=0; shift ;;
    --with-buttons) WITH_BUTTONS=1; shift ;;
    --build) BUILD_ON_DEVICE=1; shift ;;
    --skip-apt) SKIP_APT=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) printf '[deploy] 未知参数：%s（--help 查看帮助）\n' "$1" >&2; exit 2 ;;
  esac
done

log() { printf '\n[deploy] %s\n' "$*"; }
die() { printf '\n[deploy] 错误：%s\n' "$*" >&2; exit 1; }

if [ "$(uname -s)" != "Linux" ] || ! command -v systemctl >/dev/null 2>&1; then
  die "一键部署脚本需要在带 systemd 的树莓派 Linux 系统上运行。Windows 本机调试请用 deploy/run.sh 或在 app 目录执行 npm run dev。"
fi

if [ -z "$TARGET_USER" ]; then
  if [ "$(id -u)" -eq 0 ] && [ -n "${SUDO_USER:-}" ] && [ "${SUDO_USER}" != "root" ]; then
    TARGET_USER="$SUDO_USER"
  else
    TARGET_USER="$(id -un)"
  fi
fi
id "$TARGET_USER" >/dev/null 2>&1 || die "系统用户 $TARGET_USER 不存在"

if [ "$TARGET_USER" = "root" ]; then
  die "不建议用 root 运行相框服务，请加 --user <普通用户>（如 --user pi 或 --user gsv）"
fi

TARGET_GROUP="$(id -gn "$TARGET_USER")"
TARGET_HOME="$(getent passwd "$TARGET_USER" | cut -d: -f6)"
TARGET_HOME="${TARGET_HOME:-/home/$TARGET_USER}"

SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  command -v sudo >/dev/null 2>&1 || die "当前不是 root，且系统没有 sudo"
  sudo -v
  SUDO="sudo"
fi

as_user() {
  if [ "$(id -un)" = "$TARGET_USER" ]; then
    (cd "$APP_DIR" && HOME="$TARGET_HOME" "$@")
  elif [ "$(id -u)" -eq 0 ] && command -v runuser >/dev/null 2>&1; then
    (cd "$APP_DIR" && runuser -u "$TARGET_USER" -- env HOME="$TARGET_HOME" PATH="$PATH" "$@")
  else
    (cd "$APP_DIR" && sudo -u "$TARGET_USER" -- env HOME="$TARGET_HOME" PATH="$PATH" "$@")
  fi
}

find_chromium() {
  command -v chromium 2>/dev/null || command -v chromium-browser 2>/dev/null || true
}

node_ok() {
  command -v node >/dev/null 2>&1 || return 1
  node -e 'const [a,b]=process.versions.node.split(".").map(Number); process.exit(a>18||(a===18&&b>=17)?0:1)' 2>/dev/null
}

log "1/7 检查并安装系统依赖（用户：$TARGET_USER，目录：$PROJECT_ROOT）"
PKGS=()
if ! node_ok || ! command -v npm >/dev/null 2>&1; then
  PKGS+=(nodejs npm)
fi
CHROMIUM_BIN="$(find_chromium)"
if [ "$KIOSK_ENABLED" = "1" ] && ! command -v cage >/dev/null 2>&1; then
  PKGS+=(cage)
fi
if [ -z "$CHROMIUM_BIN" ] && { [ "$KIOSK_ENABLED" = "1" ] || [ "$WITH_VNC" = "1" ]; }; then
  PKGS+=(chromium)
fi
if [ "$WITH_VNC" = "1" ]; then
  command -v Xvfb >/dev/null 2>&1 || PKGS+=(xvfb)
  command -v x11vnc >/dev/null 2>&1 || PKGS+=(x11vnc)
fi
if [ "$WITH_BUTTONS" = "1" ] && ! python3 -c 'import gpiozero' >/dev/null 2>&1; then
  PKGS+=(python3-gpiozero)
fi

if [ "${#PKGS[@]}" -gt 0 ]; then
  if [ "$SKIP_APT" = "1" ]; then
    die "缺少系统软件包：${PKGS[*]}（已指定 --skip-apt，请手动安装后重试）"
  fi
  log "安装缺失软件包：${PKGS[*]}"
  $SUDO apt-get update
  $SUDO env DEBIAN_FRONTEND=noninteractive apt-get install -y "${PKGS[@]}"
else
  printf '[deploy] 系统依赖已就绪，跳过 apt\n'
fi

node_ok || die "Node 版本不满足要求（需要 >= 18.17）。当前：$(command -v node >/dev/null && node -v || echo 未安装)"
NODE_BIN="$(command -v node)"
NPM_BIN="$(command -v npm)"
CHROMIUM_BIN="$(find_chromium)"
CAGE_BIN="$(command -v cage 2>/dev/null || true)"
XVFB_BIN="$(command -v Xvfb 2>/dev/null || true)"
X11VNC_BIN="$(command -v x11vnc 2>/dev/null || true)"

if [ "$KIOSK_ENABLED" = "1" ] && { [ -z "$CAGE_BIN" ] || [ -z "$CHROMIUM_BIN" ]; }; then
  die "Kiosk 需要 cage 与 chromium，未找到对应命令"
fi
if [ "$WITH_VNC" = "1" ] && { [ -z "$XVFB_BIN" ] || [ -z "$X11VNC_BIN" ] || [ -z "$CHROMIUM_BIN" ]; }; then
  die "VNC 预览需要 Xvfb、x11vnc、chromium，未全部找到"
fi

log "2/7 安装生产依赖并检查 sharp 原生模块（必须在板子本机安装）"
SHARP_OK=0
if [ -d "$APP_DIR/node_modules" ] && as_user "$NODE_BIN" -e "import('sharp').then(()=>process.exit(0)).catch(()=>process.exit(1))"; then
  SHARP_OK=1
fi
if [ "$SHARP_OK" -eq 0 ]; then
  printf '[deploy] node_modules 不存在或 sharp 架构不匹配（例如从 Windows/其他架构板子拷贝），清理后重装\n'
  $SUDO rm -rf "$APP_DIR/node_modules"
fi
as_user "$NPM_BIN" install --omit=dev --no-audit --no-fund --no-progress --loglevel=error
as_user "$NODE_BIN" -e "import('sharp').then(()=>process.exit(0)).catch(()=>process.exit(1))" \
  || die "sharp 安装后仍无法加载，请检查 Node 版本与网络"

log "3/7 准备前端构建产物 app/dist"
NODE_MAJOR_MINOR="$(node -e 'const [a,b]=process.versions.node.split(".").map(Number); console.log(`${a} ${b}`)')"
if [ "$BUILD_ON_DEVICE" = "1" ] || [ ! -f "$APP_DIR/dist/index.html" ]; then
  read -r NMAJ NMIN <<< "$NODE_MAJOR_MINOR"
  if [ "$NMAJ" -lt 20 ] || { [ "$NMAJ" -eq 20 ] && [ "$NMIN" -lt 19 ]; }; then
    die "未找到 app/dist/index.html 或指定了 --build，但本机 Node $(node -v) < 20.19 无法运行 Vite 构建。请在电脑端 app 目录执行 npm ci && npm run build 后把 app/dist 拷到 $APP_DIR/dist，再重跑本脚本（不要加 --build）。"
  fi
  as_user "$NPM_BIN" install --include=dev --no-audit --no-fund
  as_user "$NPM_BIN" run build
fi
[ -f "$APP_DIR/dist/index.html" ] || die "app/dist/index.html 不存在"

log "4/7 生成网络环境变量并写入 app/.env"
if [ ! -f "$APP_DIR/.env" ] && [ -f "$APP_DIR/.env.example" ]; then
  cp "$APP_DIR/.env.example" "$APP_DIR/.env"
fi
export FRAME_USER="$TARGET_USER"
export FRAME_DIR="$PROJECT_ROOT"
export FRAME_ENV_FILE="$APP_DIR/.env"
export FRAME_VNC_PORT="$VNC_PORT"
export FRAME_WRITE_ENV=1
export FRAME_RESTART_SERVICES=0

ENV_ARGS=(--env-file "$APP_DIR/.env")
[ -n "$IP_ARG" ] && ENV_ARGS+=(--ip "$IP_ARG")
[ -n "$PORT_ARG" ] && ENV_ARGS+=(--port "$PORT_ARG")
[ -n "$HOST_ARG" ] && ENV_ARGS+=(--host "$HOST_ARG")
[ -n "$PUBLIC_URL_ARG" ] && ENV_ARGS+=(--public-url "$PUBLIC_URL_ARG")
[ -n "$UPLOAD_URL_ARG" ] && ENV_ARGS+=(--upload-url "$UPLOAD_URL_ARG")
[ -n "$DISPLAY_URL_ARG" ] && ENV_ARGS+=(--display-url "$DISPLAY_URL_ARG")

source "$SCRIPT_DIR/env.sh" "${ENV_ARGS[@]}"
$SUDO chown "$TARGET_USER:$TARGET_GROUP" "$APP_DIR/.env"
if [ -d "$APP_DIR/data" ]; then
  $SUDO chown -R "$TARGET_USER:$TARGET_GROUP" "$APP_DIR/data"
fi

sed_esc() {
  printf '%s' "$1" | sed -e 's/[\/&\\]/\\&/g'
}

TMP_UNIT="$(mktemp)"
trap 'rm -f "$TMP_UNIT"' EXIT

render_and_install() {
  local template="$1" dest="$2"
  local root_esc app_esc node_esc cage_esc chromium_esc xvfb_esc x11vnc_esc home_esc user_esc pass_esc port_esc
  root_esc="$(sed_esc "$PROJECT_ROOT")"
  app_esc="$(sed_esc "$APP_DIR")"
  home_esc="$(sed_esc "$TARGET_HOME")"
  user_esc="$(sed_esc "$TARGET_USER")"
  node_esc="$(sed_esc "$NODE_BIN")"
  cage_esc="$(sed_esc "$CAGE_BIN")"
  chromium_esc="$(sed_esc "$CHROMIUM_BIN")"
  xvfb_esc="$(sed_esc "$XVFB_BIN")"
  x11vnc_esc="$(sed_esc "$X11VNC_BIN")"
  pass_esc="$(sed_esc "$VNC_PASSWORD")"
  port_esc="$(sed_esc "$VNC_PORT")"

  sed -e "s|/home/%i/photo-frame|${root_esc}|g" \
      -e "s|/usr/bin/node|${node_esc}|g" \
      -e "s|/usr/bin/cage|${cage_esc}|g" \
      -e "s|/usr/bin/chromium|${chromium_esc}|g" \
      -e "s|__APP_DIR__|${app_esc}|g" \
      -e "s|__HOME_DIR__|${home_esc}|g" \
      -e "s|__FRAME_USER__|${user_esc}|g" \
      -e "s|__CHROMIUM_BIN__|${chromium_esc}|g" \
      -e "s|__XVFB_BIN__|${xvfb_esc}|g" \
      -e "s|__X11VNC_BIN__|${x11vnc_esc}|g" \
      -e "s|__VNC_PASSWORD__|${pass_esc}|g" \
      -e "s|__VNC_PORT__|${port_esc}|g" \
      "$template" > "$TMP_UNIT"
  $SUDO cp "$TMP_UNIT" "/etc/systemd/system/$dest"
  $SUDO chmod 644 "/etc/systemd/system/$dest"
}

log "5/7 安装并配置 systemd 服务"
render_and_install "$SCRIPT_DIR/photo-frame@.service" "photo-frame@.service"
$SUDO systemctl enable "photo-frame@$TARGET_USER" >/dev/null

if [ "$KIOSK_ENABLED" = "1" ]; then
  render_and_install "$SCRIPT_DIR/photo-frame-kiosk@.service" "photo-frame-kiosk@.service"
  $SUDO systemctl enable "photo-frame-kiosk@$TARGET_USER" >/dev/null
else
  $SUDO systemctl disable --now "photo-frame-kiosk@$TARGET_USER" >/dev/null 2>&1 || true
fi

if [ "$WITH_VNC" = "1" ]; then
  render_and_install "$SCRIPT_DIR/photo-frame-vnc.service" "photo-frame-vnc.service"
  render_and_install "$SCRIPT_DIR/photo-frame-vnc-browser.service" "photo-frame-vnc-browser.service"
  render_and_install "$SCRIPT_DIR/photo-frame-x11vnc.service" "photo-frame-x11vnc.service"
  $SUDO systemctl enable photo-frame-vnc.service photo-frame-vnc-browser.service photo-frame-x11vnc.service >/dev/null
elif [ "$NO_VNC" = "1" ]; then
  $SUDO systemctl disable --now photo-frame-x11vnc.service photo-frame-vnc-browser.service photo-frame-vnc.service >/dev/null 2>&1 || true
fi

if [ "$WITH_BUTTONS" = "1" ]; then
  render_and_install "$SCRIPT_DIR/photo-frame-buttons@.service" "photo-frame-buttons@.service"
  $SUDO systemctl enable "photo-frame-buttons@$TARGET_USER" >/dev/null
fi

log "6/7 重启服务并等待健康检查"
$SUDO systemctl daemon-reload
$SUDO systemctl restart "photo-frame@$TARGET_USER"
if [ "$KIOSK_ENABLED" = "1" ]; then
  $SUDO systemctl restart "photo-frame-kiosk@$TARGET_USER"
fi
if [ "$WITH_VNC" = "1" ] || $SUDO systemctl is-active --quiet photo-frame-vnc-browser.service; then
  $SUDO systemctl restart photo-frame-vnc.service photo-frame-vnc-browser.service photo-frame-x11vnc.service
fi
if [ "$WITH_BUTTONS" = "1" ]; then
  $SUDO systemctl restart "photo-frame-buttons@$TARGET_USER"
fi

HEALTH_OK=0
for _ in $(seq 1 60); do
  if node -e "fetch('http://127.0.0.1:${PORT}/api/health').then(()=>process.exit(0)).catch(()=>process.exit(1))" >/dev/null 2>&1; then
    HEALTH_OK=1
    break
  fi
  sleep 1
done

if [ "$HEALTH_OK" -ne 1 ]; then
  $SUDO systemctl status "photo-frame@$TARGET_USER" --no-pager || true
  $SUDO journalctl -u "photo-frame@$TARGET_USER" -n 30 --no-pager || true
  die "后端在 60 秒内未通过健康检查（127.0.0.1:$PORT/api/health），请查看上方日志"
fi

log "7/7 部署完成，相框服务已在运行并设为开机自启"
printf '\n'
printf '  管理后台（网页）：    %s\n' "$FRAME_PUBLIC_URL"
printf '  全屏展示页：          %s/display\n' "$FRAME_PUBLIC_URL"
printf '  手机扫码上传地址：    %s\n' "$FRAME_UPLOAD_URL"
if [ "$KIOSK_ENABLED" = "1" ]; then
  printf '  物理屏 Kiosk 服务：   photo-frame-kiosk@%s（已启用）\n' "$TARGET_USER"
else
  printf '  物理屏 Kiosk 服务：   未启用（--no-kiosk）\n'
fi
if [ "$WITH_VNC" = "1" ] || $SUDO systemctl is-active --quiet photo-frame-vnc-browser.service; then
  printf '  MobaXterm VNC 预览：  %s:%s（密码：%s）\n' "$FRAME_LAN_IP" "$VNC_PORT" "$VNC_PASSWORD"
  printf '                        接 HDMI 屏后可执行：bash deploy/deploy.sh --no-vnc\n'
fi
printf '\n'
printf '  常用命令：\n'
printf '    查看日志   sudo journalctl -u photo-frame@%s -f\n' "$TARGET_USER"
printf '    重启服务   sudo systemctl restart photo-frame@%s\n' "$TARGET_USER"
printf '    换 IP/端口 source deploy/env.sh --restart   （若 IP 变化建议重跑 bash deploy/deploy.sh 同步 .env）\n'
printf '    后台调试   bash deploy/run.sh --port 7101 --daemon   （用 --stop 停止调试进程）\n'
printf '\n'
