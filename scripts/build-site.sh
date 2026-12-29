#!/usr/bin/env bash
# 사이트로 내보낼 파일만 _site/ 에 모은다 (배포 직전에 실행).
#   전에는 저장소 전체를 배포해서 문서·동기화 스크립트·설정까지 누구나 열어 볼 수 있었다 (2026-12-30).
#   새 화면 폴더를 만들면 아래 SITE 에 더해야 사이트에 나온다. functions/ 는 wrangler 가 저장소에서 바로 묶는다.
set -euo pipefail
cd "$(dirname "$0")/.."
SITE=(index.html manual.html vandocs.html ecount.html app.css auth-guard.js m-core.js _headers _redirects
      app forms m ok one products q quote talk)
rm -rf _site && mkdir _site
# 저장소에 등록된 파일만 (받아 둔 실데이터나 임시 파일이 섞이지 않게)
git ls-files -z -- "${SITE[@]}" | xargs -0 cp --parents -t _site
for f in "${SITE[@]}"; do [ -e "_site/$f" ] || { echo "❌ $f 이(가) 없습니다"; exit 1; }; done
echo "✅ _site: $(find _site -type f | wc -l)개 파일"
