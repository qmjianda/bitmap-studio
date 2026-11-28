#!/usr/bin/env bash
# 构建单文件产物 + 无浏览器端到端测试（jsdom）。
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
echo "▸ smoke"
node scripts/smoke.mjs
echo "▸ e2e"
node scripts/e2e.mjs
rm -f dist/_smoke.mjs dist/_test.mjs dist/_probe.mjs
echo "✓ all tests passed"
