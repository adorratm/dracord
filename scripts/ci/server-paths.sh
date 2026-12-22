#!/usr/bin/env bash
# stdin: değişen dosya yolları (satır başına bir). Sunucu imajlarını etkileyen en az bir
# dosya varsa 0 (deploy gerekli), hepsi yalnız istemci/doküman ise 1 döner.
# Emin olunamayan her şey sunucu sayılır (güvenli taraf).
set -uo pipefail
CLIENT_ONLY='^(apps/(desktop|desktop-ui|mobile)/|docs/|[^/]+\.md$|\.github/workflows/(desktop-release|desktop-e2e|mobile-build|mobile-ota|docs-mintlify|publish-[a-z-]+)\.yml$)'
any=0
while IFS= read -r f; do
  [[ -z "$f" ]] && continue
  any=1
  # paket tanımları yarn çalışma alanının parçası: sunucu imajları da kopyalıyor
  if [[ "$f" =~ /package\.json$ ]] || ! [[ "$f" =~ $CLIENT_ONLY ]]; then
    exit 0
  fi
done
# boş liste: emin değiliz → deploy et
[[ "$any" == 1 ]] && exit 1 || exit 0
