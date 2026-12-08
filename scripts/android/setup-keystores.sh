#!/usr/bin/env bash
set -euo pipefail

# Interactive Android Keystore Generator & macOS Keychain Setup for Fruitopia
#
# - Generates independent RSA 2048-bit keystores with 10,000-day validity
# - Stores keystores in gitignored project directory keystores/android/
# - Never overwrites existing keystores
# - Prompts securely via /dev/tty (no echo) and stores passwords in macOS Keychain
#   via `security -i` hex encoding (never passed on CLI args, never printed)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
KEYSTORE_DIR="${FRUITOPIA_KEYSTORE_DIR:-${PROJECT_ROOT}/keystores/android}"
TARGET_ENV="all"
STORE_IN_KEYCHAIN="true"

usage() {
  cat <<'EOF'
Usage: ./scripts/android/setup-keystores.sh [options]

Options:
  --env <staging|production|all>   Which keystore(s) to set up (default: all)
  --no-keychain                    Generate keystore(s) without saving passwords to macOS Keychain
  -h, --help                       Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env)
      [[ $# -ge 2 ]] || { echo "ERROR: --env requires a value" >&2; exit 1; }
      TARGET_ENV="$2"
      shift 2
      ;;
    --no-keychain)
      STORE_IN_KEYCHAIN="false"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "ERROR: Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

case "$TARGET_ENV" in
  staging|production|all) ;;
  *)
    echo "ERROR: Invalid --env value '$TARGET_ENV'. Must be staging, production, or all." >&2
    exit 1
    ;;
esac

if [[ ! -t 0 ]] && [[ ! -r /dev/tty ]]; then
  echo "ERROR: This script requires an interactive Terminal (/dev/tty) to enter passwords securely." >&2
  exit 1
fi

# Locate JDK 17 keytool
resolve_keytool() {
  if [[ -n "${JAVA_HOME:-}" && -x "${JAVA_HOME}/bin/keytool" ]]; then
    echo "${JAVA_HOME}/bin/keytool"
    return 0
  fi
  if [[ -x "/opt/homebrew/opt/openjdk@17/bin/keytool" ]]; then
    echo "/opt/homebrew/opt/openjdk@17/bin/keytool"
    return 0
  fi
  local jh
  if jh="$(/usr/libexec/java_home -v 17 2>/dev/null)" && [[ -x "${jh}/bin/keytool" ]]; then
    echo "${jh}/bin/keytool"
    return 0
  fi
  if command -v keytool >/dev/null 2>&1; then
    command -v keytool
    return 0
  fi
  echo "ERROR: keytool not found. Install OpenJDK 17 (e.g. brew install openjdk@17)." >&2
  return 1
}

KEYTOOL_BIN="$(resolve_keytool)"

# Securely store a password in macOS Keychain without passing it on CLI argv
save_to_keychain() {
  local service="$1"
  local account="$2"
  local label="$3"
  local secret_var_name="$4"
  local secret_val="${!secret_var_name}"
  local hex_secret

  if ! command -v security >/dev/null 2>&1; then
    echo "WARNING: macOS 'security' CLI not found; skipping Keychain storage." >&2
    return 1
  fi

  hex_secret="$(_FRUITOPIA_SECRET_TMP="$secret_val" python3 -c 'import os, sys; sys.stdout.write(os.environ["_FRUITOPIA_SECRET_TMP"].encode("utf-8").hex())')"

  # Use interactive stdin mode so the secret never appears in `ps` arguments
  printf 'add-generic-password -U -a "%s" -s "%s" -l "%s" -T /usr/bin/security -X %s\n' \
    "$account" "$service" "$label" "$hex_secret" | security -i >/dev/null

  unset hex_secret secret_val
}

prompt_new_password() {
  local prompt_label="$1"
  local out_var="$2"
  local pw1="" pw2=""

  while true; do
    printf '%s (min 6 characters, input hidden): ' "$prompt_label" >/dev/tty
    IFS= read -r -s pw1 </dev/tty
    printf '\n' >/dev/tty

    if [[ ${#pw1} -lt 6 ]]; then
      echo "Password must be at least 6 characters (keytool requirement). Please try again." >/dev/tty
      continue
    fi

    printf 'Confirm %s: ' "$prompt_label" >/dev/tty
    IFS= read -r -s pw2 </dev/tty
    printf '\n' >/dev/tty

    if [[ "$pw1" != "$pw2" ]]; then
      echo "Passwords did not match. Please try again." >/dev/tty
      continue
    fi

    printf -v "$out_var" '%s' "$pw1"
    unset pw1 pw2
    return 0
  done
}

prompt_existing_password() {
  local prompt_label="$1"
  local out_var="$2"
  local pw=""

  printf '%s (input hidden): ' "$prompt_label" >/dev/tty
  IFS= read -r -s pw </dev/tty
  printf '\n' >/dev/tty
  printf -v "$out_var" '%s' "$pw"
  unset pw
}

setup_single_keystore() {
  local env_name="$1"
  local ks_filename="$2"
  local alias_name="$3"
  local keychain_service="$4"
  local default_cn="$5"

  local ks_path="${KEYSTORE_DIR}/${ks_filename}"

  echo ""
  echo "============================================================"
  echo " Fruitopia Android Keystore Setup: ${env_name}"
  echo "============================================================"
  echo "  Keystore path : ${ks_path}"
  echo "  Key alias     : ${alias_name}"
  echo "  Algorithm     : RSA 2048-bit (PKCS12)"
  echo "  Validity      : 10,000 days"
  echo "  Keychain svc  : ${keychain_service}"
  echo ""

  mkdir -p "$KEYSTORE_DIR"
  chmod 700 "$KEYSTORE_DIR"

  local store_pass=""
  local key_pass=""

  if [[ -f "$ks_path" ]]; then
    echo "Keystore ALREADY EXISTS at: ${ks_path}"
    echo "Refusing to overwrite existing keystore."
    if [[ "$STORE_IN_KEYCHAIN" == "true" ]]; then
      local answer=""
      printf 'Store/update password for existing %s keystore in macOS Keychain? [y/N]: ' "$env_name" >/dev/tty
      IFS= read -r answer </dev/tty
      if [[ "$answer" =~ ^[Yy]$ ]]; then
        prompt_existing_password "Existing ${env_name} keystore password" store_pass
        # Verify password & alias against existing keystore via env var (not argv)
        if ! _KS_PASS="$store_pass" "$KEYTOOL_BIN" -list \
          -keystore "$ks_path" \
          -alias "$alias_name" \
          -storepass:env _KS_PASS >/dev/null 2>&1; then
          unset store_pass
          echo "ERROR: Failed to verify existing keystore password or alias '${alias_name}'." >&2
          return 1
        fi
        printf 'Does the key alias use a DIFFERENT password from the keystore? [y/N]: ' >/dev/tty
        IFS= read -r answer </dev/tty
        if [[ "$answer" =~ ^[Yy]$ ]]; then
          prompt_existing_password "Existing ${env_name} key alias password" key_pass
        else
          key_pass="$store_pass"
        fi
        save_to_keychain "$keychain_service" "keystore-password" "Fruitopia Android (${env_name}) Keystore Password" store_pass
        save_to_keychain "$keychain_service" "key-password" "Fruitopia Android (${env_name}) Key Password" key_pass
        echo "Verified keystore and saved credentials to macOS Keychain (${keychain_service})."
      fi
    fi
    unset store_pass key_pass
    return 0
  fi

  local dname_cn="$default_cn"
  local dname_ou="Mobile Engineering"
  local dname_o="Fruitopia"
  local dname_l="Ho Chi Minh"
  local dname_st="HCM"
  local dname_c="VN"
  local dname="CN=${dname_cn}, OU=${dname_ou}, O=${dname_o}, L=${dname_l}, ST=${dname_st}, C=${dname_c}"

  echo "Certificate subject (default): ${dname}"
  local custom_dn=""
  printf 'Press Enter to accept default subject, or enter a custom X.500 DN: ' >/dev/tty
  IFS= read -r custom_dn </dev/tty
  if [[ -n "$custom_dn" ]]; then
    dname="$custom_dn"
  fi

  prompt_new_password "New ${env_name} keystore password" store_pass
  # PKCS12 keystores use the same password for keystore and private key entry
  key_pass="$store_pass"

  # Pass passwords via environment variables (-storepass:env / -keypass:env)
  # so they never appear in command-line process arguments.
  _KS_STORE_PASS="$store_pass" _KS_KEY_PASS="$key_pass" "$KEYTOOL_BIN" -genkeypair \
    -v \
    -storetype PKCS12 \
    -keystore "$ks_path" \
    -alias "$alias_name" \
    -keyalg RSA \
    -keysize 2048 \
    -sigalg SHA256withRSA \
    -validity 10000 \
    -dname "$dname" \
    -storepass:env _KS_STORE_PASS \
    -keypass:env _KS_KEY_PASS >/dev/null

  chmod 600 "$ks_path"
  echo "Generated keystore: ${ks_path} (permissions 600)"

  # Show non-sensitive certificate summary (fingerprint & validity)
  _KS_STORE_PASS="$store_pass" "$KEYTOOL_BIN" -list -v \
    -keystore "$ks_path" \
    -alias "$alias_name" \
    -storepass:env _KS_STORE_PASS | grep -E 'Alias name:|Valid from:|SHA256:|Signature algorithm name:|Subject Public Key Algorithm:' || true

  if [[ "$STORE_IN_KEYCHAIN" == "true" ]]; then
    save_to_keychain "$keychain_service" "keystore-password" "Fruitopia Android (${env_name}) Keystore Password" store_pass
    save_to_keychain "$keychain_service" "key-password" "Fruitopia Android (${env_name}) Key Password" key_pass
    echo "Saved signing passwords securely to macOS Keychain (${keychain_service})."
  else
    echo "Skipped macOS Keychain storage (--no-keychain). Configure signing credentials before building."
  fi

  unset store_pass key_pass
}

if [[ "$TARGET_ENV" == "staging" || "$TARGET_ENV" == "all" ]]; then
  setup_single_keystore \
    "Staging" \
    "fruitopia-staging.jks" \
    "fruitopia-staging" \
    "com.fruitopia.android.staging" \
    "Fruitopia Staging"
fi

if [[ "$TARGET_ENV" == "production" || "$TARGET_ENV" == "all" ]]; then
  setup_single_keystore \
    "Production" \
    "fruitopia-production.jks" \
    "fruitopia-production" \
    "com.fruitopia.android.production" \
    "Fruitopia"
fi

echo ""
echo "Keystore setup complete."
echo "IMPORTANT: Back up keystores/android/ and your passwords in a secure password manager / offline vault."
