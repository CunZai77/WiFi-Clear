#!/bin/bash
# Compares, for the app and every extension in a re-signed WiFi Clear package, the entitlements it was really
# signed with (codesign) and the entitlements its embedded provisioning profile allows. Run it on a Mac:
#
#   ios/tools/verify-signing.sh WiFi-Clear-signed.ipa      (or a .app)
#
# It prints bundle IDs and entitlement keys and values only: no certificates, no profile contents beyond the
# Entitlements dictionary, nothing is written outside a temporary folder, and nothing is imported into a keychain.
set -euo pipefail

if [[ $# -ne 1 || ! -e "$1" ]]; then
    echo "usage: $0 <signed .ipa or .app>" >&2
    exit 2
fi

WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
if [[ "$1" == *.ipa ]]; then
    ditto -x -k "$1" "$WORK/x"
    APP=$(find "$WORK/x/Payload" -maxdepth 1 -name "*.app" | head -1)
else
    APP="$1"
fi
[[ -d "$APP" ]] || { echo "no .app found" >&2; exit 2; }

KEYS=(application-identifier
      com.apple.developer.team-identifier
      com.apple.security.application-groups
      keychain-access-groups
      com.apple.developer.networking.networkextension
      com.apple.developer.networking.wifi-info
      com.apple.developer.networking.HotspotConfiguration
      com.apple.developer.networking.HotspotHelper
      get-task-allow)

# One key of a plist as a single line ("a, b" for arrays; "-" when absent).
value() {
    local out
    out=$(/usr/libexec/PlistBuddy -c "Print :$2" "$1" 2>/dev/null | sed -e 's/^ *//' | grep -v -e '^Array {$' -e '^}$' | paste -sd, - | sed 's/,/, /g') || true
    echo "${out:--}"
}

# The Entitlements dictionary of a profile, without importing anything (openssl), else via security cms.
profile_entitlements() {
    local raw="$WORK/profile.plist"
    if ! /usr/bin/openssl smime -verify -noverify -nosigs -inform DER -in "$1" -out "$raw" 2>/dev/null; then
        security cms -D -i "$1" > "$raw" 2>/dev/null || return 1
    fi
    /usr/libexec/PlistBuddy -x -c "Print :Entitlements" "$raw" > "$2" 2>/dev/null
}

BUNDLES=("$APP")
for dir in Extensions PlugIns; do
    if [[ -d "$APP/$dir" ]]; then
        echo "$dir/: present"
        while IFS= read -r -d '' appex; do BUNDLES+=("$appex"); done < <(find "$APP/$dir" -maxdepth 1 -name "*.appex" -print0 | sort -z)
    else
        echo "$dir/: not present"
    fi
done

declare -a GROUPS_SIGNED
for b in "${BUNDLES[@]}"; do
    rel=${b#"$APP"}; rel=${rel#/}; rel=${rel:-<app>}
    id=$(/usr/libexec/PlistBuddy -c "Print :CFBundleIdentifier" "$b/Info.plist" 2>/dev/null || echo "?")
    echo
    echo "== $rel  ($id)"
    signed="$WORK/signed.plist"; prof="$WORK/prof-ent.plist"
    rm -f "$signed" "$prof"
    if codesign -d --entitlements - --xml "$b" > "$signed" 2>/dev/null && [[ -s "$signed" ]]; then :; else
        echo "   signature: none or unreadable"; : > "$signed"
    fi
    if [[ -f "$b/embedded.mobileprovision" ]]; then
        profile_entitlements "$b/embedded.mobileprovision" "$prof" || { echo "   embedded.mobileprovision: unreadable"; : > "$prof"; }
    else
        echo "   embedded.mobileprovision: MISSING"
        : > "$prof"
    fi
    for k in "${KEYS[@]}"; do
        printf '   %-52s signed: %s\n   %-52s profile: %s\n' "$k" "$(value "$signed" "$k")" "" "$(value "$prof" "$k")"
    done
    GROUPS_SIGNED+=("$id|$(value "$signed" com.apple.security.application-groups)|$(value "$signed" com.apple.developer.networking.networkextension)")
done

echo
echo "== checks"
app_groups=$(echo "${GROUPS_SIGNED[0]}" | cut -d'|' -f2)
[[ ${#GROUPS_SIGNED[@]} -gt 1 ]] || { echo "no extensions in this package"; exit 0; }
for entry in "${GROUPS_SIGNED[@]:1}"; do
    id=${entry%%|*}; rest=${entry#*|}; groups=${rest%%|*}; ne=${rest#*|}
    shared="none"
    IFS=', ' read -r -a list <<< "$groups"
    for g in "${list[@]}"; do [[ "$g" != "-" && ", $app_groups, " == *", $g, "* ]] && { shared="$g"; break; }; done
    [[ "$ne" == *hotspot-provider* ]] && hp="yes" || hp="NO"
    echo "$id: app group shared with the app: $shared; networkextension hotspot-provider: $hp"
done
