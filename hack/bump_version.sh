#!/bin/bash
set -e

# ============================================================
#  Token Client 版本提交脚本
#  递增版本号 → 更新 hack/.version / build/config.yml → git commit → tag → push
#
#  用法:
#    ./hack/bump_version.sh              # patch 递增: 0.0.1 -> 0.0.2
#    ./hack/bump_version.sh minor        # minor 递增: 0.0.1 -> 0.1.0
#    ./hack/bump_version.sh major        # major 递增: 0.0.1 -> 1.0.0
#    ./hack/bump_version.sh 1.2.3        # 直接指定版本
#
#  发布后续步骤（各平台构建资产 + 发布）:
#    ./hack/release.sh                   # 每个平台运行一次
#    ./hack/release.sh --publish         # 全部构建完成后发布
# ============================================================

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR/../"

# ── dry-run 模式 ─────────────────────────────────────────
DRY=false
if [ "$1" = "--dry-run" ]; then
    DRY=true
    shift
fi

# ── 当前版本 ──────────────────────────────────────────────
CURRENT="$(cat "$DIR/.version" 2>/dev/null | tr -d '[:space:]')"
[ -z "$CURRENT" ] && CURRENT="0.0.1"

ARG="${1:-patch}"

case "$ARG" in
    patch|minor|major)
        IFS='.' read -r MAJ MIN PAT <<< "$CURRENT"
        case "$ARG" in
            patch) PAT=$((PAT + 1)) ;;
            minor) MIN=$((MIN + 1)); PAT=0 ;;
            major) MAJ=$((MAJ + 1)); MIN=0; PAT=0 ;;
        esac
        NEW="$MAJ.$MIN.$PAT"
        ;;
    *)
        if ! echo "$ARG" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
            echo "ERROR: invalid version: $ARG (expected: patch|minor|major|X.Y.Z)"
            exit 1
        fi
        NEW="$ARG"
        ;;
esac

echo "==> Version bump: $CURRENT -> $NEW"

# ── 未提交更改检查 ───────────────────────────────────────
CHANGED=$(git status --porcelain | grep -v '^??' | head -20)
if [ -n "$CHANGED" ] && [ "$DRY" != "true" ]; then
    echo ""
    echo "!! 有未提交的更改（会被包含进本次 commit）："
    echo "$CHANGED"
    echo ""
    read -r -p "继续提交？[y/N] " CONFIRM
    if [ "$CONFIRM" != "y" ] && [ "$CONFIRM" != "Y" ]; then
        echo "已取消"
        exit 1
    fi
fi

# ── 更新版本文件 ─────────────────────────────────────────
if [ "$DRY" = "true" ]; then
    echo "==> 将更新 hack/.version: $CURRENT -> $NEW"
elif [ -f build/config.yml ] && grep -q '^  version:' build/config.yml; then
    echo -n "$NEW" > "$DIR/.version"
    sed -i "s/^  version: .*/  version: \"$NEW\"/" build/config.yml
    echo "==> 已更新 hack/.version 和 build/config.yml"
else
    echo -n "$NEW" > "$DIR/.version"
    echo "==> 已更新 hack/.version"
fi

# ── git commit + tag + push ──────────────────────────────
if [ "$DRY" = "true" ]; then
    echo ""
    echo "  [dry-run] 将执行："
    echo "    git add hack/.version build/config.yml"
    echo "    git commit -m \"Bump version to v$NEW\""
    echo "    git tag v$NEW && git push origin <分支> v$NEW"
    echo ""
    exit 0
fi

git add hack/.version build/config.yml
GIT_EDITOR=true git commit -m "Bump version to v$NEW"
git tag "v$NEW"

BRANCH=$(git rev-parse --abbrev-ref HEAD)
echo "==> 推送 $BRANCH 与 tag v$NEW ..."
git push origin "$BRANCH"
git push origin "v$NEW"

echo ""
echo "  ✅ v$NEW 已提交并推送"
echo ""
echo "  下一步（自动）："
echo "    push 的 tag v$NEW 会自动触发 GitHub Actions"
echo "    （.github/workflows/release.yml 三平台并行构建 → 合并 SHA256SUMS → 发布 Release，"
echo "      包含 updater 资产与 dmg 安装包）"
echo ""
