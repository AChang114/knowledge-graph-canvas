#!/usr/bin/env bash
# 知识图谱 · 一键启动（macOS / Linux）
# Windows 请双击 start.bat，或运行 npm start
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "未检测到 Node.js，请先安装 Node 20.19+ / 22.12+。"
  exit 1
fi

exec node scripts/start.mjs
