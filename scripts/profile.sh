#!/usr/bin/env bash
set -euo pipefail
case "${1:?restore or save}" in
restore)
  mkdir -p "$PROFILE"
  if [ -f /tmp/profile.tar.gz.gpg ]; then
    gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 --decrypt /tmp/profile.tar.gz.gpg 3<<<"$PROFILE_PASSPHRASE" > /tmp/profile.tar.gz
    tar -xzf /tmp/profile.tar.gz -C "$(dirname "$PROFILE")"
    rm -f "$PROFILE/SingletonLock" "$PROFILE/SingletonSocket" "$PROFILE/SingletonCookie"
    echo 'PROFILE_RESTORED=true' >> "$GITHUB_ENV"
    echo 'Encrypted profile restored (cookies and site storage).'
  else
    echo 'PROFILE_RESTORED=false' >> "$GITHUB_ENV"
    echo 'No backup found. Manual login required.'
  fi
  ;;
save)
  # Never replace a good backup with an empty profile after startup failure.
  test -f /tmp/chrome.pid
  test -f "$PROFILE/Local State"
  kill -TERM "$(cat /tmp/chrome.pid)" 2>/dev/null || true
  for i in $(seq 1 45); do
    if ! kill -0 "$(cat /tmp/chrome.pid)" 2>/dev/null; then break; fi
    sleep 1
  done
  if kill -0 "$(cat /tmp/chrome.pid)" 2>/dev/null; then
    echo '::error::Chrome did not stop cleanly; refusing an inconsistent backup.'
    exit 1
  fi
  # Keep the whole profile, including app storage. Exclude only disposable caches/locks.
  tar -czf /tmp/profile.tar.gz \
    --exclude='Singleton*' --exclude='*/Cache' --exclude='*/Code Cache' \
    --exclude='*/GPUCache' --exclude='*/ShaderCache' --exclude='*/GrShaderCache' \
    --exclude='*/Crashpad' --exclude='*/component_crx_cache' \
    -C "$(dirname "$PROFILE")" "$(basename "$PROFILE")"
  gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 \
    --symmetric --cipher-algo AES256 -o /tmp/profile.tar.gz.gpg.new /tmp/profile.tar.gz 3<<<"$PROFILE_PASSPHRASE"
  mv /tmp/profile.tar.gz.gpg.new /tmp/profile.tar.gz.gpg
  echo 'ready=true' >> "$GITHUB_OUTPUT"
  echo 'Encrypted profile ready for upload.'
  ;;
*) exit 2 ;;
esac
