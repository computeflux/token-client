#!/bin/bash
set -euo pipefail

# ============================================================
#  publish_release.sh — 发布 GitHub Release（纯 curl REST API）
#
#  用法: ./hack/publish_release.sh <assets_dir> <tag> <owner/repo> <gh_token>
#
#  功能:
#    1. 确保 tag 存在（不存在则基于当前分支创建并 push）
#    2. 对 assets_dir 内全部文件生成 SHA256SUMS（排除自身）
#    3. 创建或复用 release
#    4. 逐资产幂等上传（同名先删后传）
#
#  环境要求: git、curl、python3
#  不依赖 gh CLI（旧版 gh 的 release create --json 与上传存在兼容问题）
# ============================================================

ASSETS="${1:?缺少 assets 目录}"
TAG="${2:?缺少 tag}"
REPO="${3:?缺少 owner/repo}"
TOKEN="${4:?缺少 GH_TOKEN}"

API="https://api.github.com/repos/$REPO"
UPLOADS="https://uploads.github.com/repos/$REPO"

[ -d "$ASSETS" ] || { echo "ERROR: assets 目录不存在: $ASSETS"; exit 1; }
[ -n "$(ls -A "$ASSETS")" ] || { echo "ERROR: assets 目录为空: $ASSETS"; exit 1; }

# ── 1. 确保 tag 存在 ─────────────────────────────────────
if ! git rev-parse "$TAG" >/dev/null 2>&1; then
    echo "==> tag $TAG 不存在，创建并推送"
    git tag "$TAG"
    git push origin "$TAG"
fi

# ── 2. 生成 SHA256SUMS（对目录内全部文件重新计算） ───────
echo "==> 生成 SHA256SUMS ..."
# sha256sum 输出 "hash  ./file"，去掉文件名前的 ./ 前缀
(cd "$ASSETS" && find . -maxdepth 1 -type f ! -name SHA256SUMS -exec sha256sum {} \; \
    | sed 's|  \./|  |' | sort > SHA256SUMS)
cat "$ASSETS/SHA256SUMS"
echo "==> 校验哈希 ..."
(cd "$ASSETS" && sha256sum -c SHA256SUMS)

# ── 3. 获取或创建 release ────────────────────────────────
RELEASE_ID=$(curl -s -H "Authorization: Bearer $TOKEN" "$API/releases/tags/$TAG" \
    | python3 -c "import sys,json; print(json.load(sys.stdin).get('id',''))")
if [ -z "$RELEASE_ID" ]; then
    echo "==> 创建 Release $TAG"
    RESP=$(curl -s -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
        -d "{\"tag_name\":\"$TAG\",\"name\":\"$TAG\",\"body\":\"Token Client $TAG\"}" "$API/releases")
    RELEASE_ID=$(echo "$RESP" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d.get('id',''))")
    [ -z "$RELEASE_ID" ] && { echo "创建失败: $RESP"; exit 1; }
else
    echo "==> Release $TAG 已存在"
fi
echo "==> Release ID: $RELEASE_ID"

# ── 4. 逐资产幂等上传 ────────────────────────────────────
for f in "$ASSETS"/*; do
    [ -f "$f" ] || continue
    name=$(basename "$f")
    echo "==> 上传: $name"

    # 同名资产先删后传（兼容紧凑与格式化 JSON："name":"x" 或 "name": "x"）
    EXISTING=$(curl -s -H "Authorization: Bearer $TOKEN" "$API/releases/$RELEASE_ID/assets?per_page=100")
    if echo "$EXISTING" | grep -q "\"name\": *\"$name\""; then
        ASSET_ID=$(echo "$EXISTING" | python3 -c "import sys,json; d=json.load(sys.stdin); print([a['id'] for a in d if a['name']=='$name'][0])")
        echo "   - 删除旧资产 id=$ASSET_ID"
        curl -sS -X DELETE -H "Authorization: Bearer $TOKEN" "$API/releases/assets/$ASSET_ID"
    fi

    RESP=$(curl -sS -X POST -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/octet-stream" \
        --data-binary @"$f" "$UPLOADS/releases/$RELEASE_ID/assets?name=$name")
    if ! echo "$RESP" | grep -q '"state": *"uploaded"'; then
        echo "上传失败: $name"
        echo "$RESP"
        exit 1
    fi
done

echo ""
echo "==> 发布完成: $TAG"
echo "    https://github.com/$REPO/releases/tag/$TAG"
