#!/usr/bin/env bash
# Shared helper library for Fruitopia Android build automation on macOS.
# Sourced by scripts/android/build-staging.sh and scripts/android/build-production.sh.
# Compatible with macOS default Bash 3.2+.

set -euo pipefail

# Never trace secrets
set +x

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/../.." && pwd)"
INIT_GRADLE_SCRIPT="${SCRIPT_DIR}/android-signing.init.gradle"
KEYSTORE_DIR_DEFAULT="${PROJECT_ROOT}/keystores/android"

# Runtime globals
COCOS_CREATOR_BIN=""
EXPECTED_COCOS_VERSION=""
ANDROID_SDK_DIR=""
ANDROID_NDK_DIR=""
ANDROID_NDK_VERSION=""
ANDROID_BUILD_TOOLS_DIR=""
ANDROID_BUILD_TOOLS_VERSION=""
ANDROID_CMAKE_BIN=""
APKSIGNER_BIN=""
AAPT2_BIN=""
KEYTOOL_BIN=""
JARSIGNER_BIN=""
BUNDLETOOL_BIN=""
RUNTIME_CONFIG_FILE=""
EXPECTED_CERT_SHA256=""

log_info() {
  printf '[fruitopia-android] %s\n' "$*"
}

log_step() {
  printf '\n[fruitopia-android] ==> %s\n' "$*"
}

log_warn() {
  printf '[fruitopia-android] WARNING: %s\n' "$*" >&2
}

log_error() {
  printf '[fruitopia-android] ERROR: %s\n' "$*" >&2
}

cleanup_runtime_state() {
  if [[ -n "${RUNTIME_CONFIG_FILE:-}" && -f "${RUNTIME_CONFIG_FILE}" ]]; then
    rm -f "${RUNTIME_CONFIG_FILE}"
  fi
  unset FRUITOPIA_KEYSTORE_PASSWORD FRUITOPIA_KEY_PASSWORD _KS_PASS 2>/dev/null || true
}
trap cleanup_runtime_state EXIT

normalize_sha256() {
  printf '%s' "$1" | tr '[:upper:]' '[:lower:]' | tr -d ':[:space:]'
}

load_optional_toolchain_env() {
  local local_env="${PROJECT_ROOT}/config/android/local-toolchain.local.env"
  if [[ -f "${local_env}" ]]; then
    log_info "Loading local toolchain overrides from config/android/local-toolchain.local.env"
    # shellcheck disable=SC1090
    source "${local_env}"
  fi
}

detect_and_validate_environment() {
  log_step "Validating macOS Android & Cocos Creator toolchain"

  load_optional_toolchain_env

  if ! command -v python3 >/dev/null 2>&1; then
    log_error "python3 is required but not found on PATH."
    return 1
  fi

  # 1. Detect expected Cocos Creator version from package.json
  local pkg_json="${PROJECT_ROOT}/package.json"
  if [[ ! -f "${pkg_json}" ]]; then
    log_error "package.json not found at ${pkg_json}"
    return 1
  fi
  EXPECTED_COCOS_VERSION="$(python3 -c 'import json, sys; d=json.load(open(sys.argv[1])); print(d.get("creator", {}).get("version", ""))' "${pkg_json}")"
  if [[ -z "${EXPECTED_COCOS_VERSION}" ]]; then
    log_error "Could not read creator.version from package.json"
    return 1
  fi

  # Locate Cocos Creator binary matching project version
  if [[ -z "${COCOS_CREATOR_BIN:-}" ]]; then
    local candidate="/Applications/Cocos/Creator/${EXPECTED_COCOS_VERSION}/CocosCreator.app/Contents/MacOS/CocosCreator"
    if [[ -x "${candidate}" ]]; then
      COCOS_CREATOR_BIN="${candidate}"
    fi
  fi
  if [[ -z "${COCOS_CREATOR_BIN:-}" || ! -x "${COCOS_CREATOR_BIN}" ]]; then
    log_error "Cocos Creator ${EXPECTED_COCOS_VERSION} executable not found. Expected at /Applications/Cocos/Creator/${EXPECTED_COCOS_VERSION}/CocosCreator.app or set COCOS_CREATOR_BIN."
    return 1
  fi

  # Verify Cocos Creator app version matches package.json
  local info_plist
  info_plist="$(cd "$(dirname "${COCOS_CREATOR_BIN}")/.." && pwd)/Info.plist"
  if [[ -f "${info_plist}" ]]; then
    local installed_ver
    installed_ver="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "${info_plist}" 2>/dev/null || true)"
    if [[ -n "${installed_ver}" && "${installed_ver}" != "${EXPECTED_COCOS_VERSION}" ]]; then
      log_warn "Installed Cocos Creator version (${installed_ver}) differs from package.json (${EXPECTED_COCOS_VERSION})."
    fi
  fi

  # 2. Validate JDK 17+
  if [[ -z "${JAVA_HOME:-}" || ! -x "${JAVA_HOME}/bin/java" ]]; then
    local jh=""
    if jh="$(/usr/libexec/java_home -v 17 2>/dev/null)" && [[ -x "${jh}/bin/java" ]]; then
      JAVA_HOME="${jh}"
    elif [[ -x "/opt/homebrew/opt/openjdk@17/bin/java" ]]; then
      JAVA_HOME="/opt/homebrew/opt/openjdk@17"
    fi
  fi
  if [[ -z "${JAVA_HOME:-}" || ! -x "${JAVA_HOME}/bin/java" ]]; then
    log_error "JDK 17+ not found. Install OpenJDK 17 (brew install openjdk@17) or set JAVA_HOME."
    return 1
  fi
  # Resolve symlinked Homebrew JAVA_HOME to real JDK Contents/Home if present
  if [[ -d "${JAVA_HOME}/libexec/openjdk.jdk/Contents/Home" ]]; then
    JAVA_HOME="$(cd "${JAVA_HOME}/libexec/openjdk.jdk/Contents/Home" && pwd)"
  fi
  export JAVA_HOME

  local java_ver_line java_major
  java_ver_line="$("${JAVA_HOME}/bin/java" -version 2>&1 | head -n 1)"
  java_major="$(printf '%s' "${java_ver_line}" | sed -nE 's/.*"([0-9]+)\..*/\1/p')"
  if [[ -z "${java_major}" || "${java_major}" -lt 17 ]]; then
    log_error "JDK 17+ is required for AGP 8.10.1 / Gradle 8.11.1. Found: ${java_ver_line}"
    return 1
  fi

  KEYTOOL_BIN="${JAVA_HOME}/bin/keytool"
  JARSIGNER_BIN="${JAVA_HOME}/bin/jarsigner"
  if [[ ! -x "${KEYTOOL_BIN}" || ! -x "${JARSIGNER_BIN}" ]]; then
    log_error "keytool or jarsigner missing under ${JAVA_HOME}/bin"
    return 1
  fi

  # 3. Validate Android SDK
  ANDROID_SDK_DIR="${ANDROID_SDK_ROOT:-${ANDROID_HOME:-$HOME/Library/Android/sdk}}"
  if [[ ! -d "${ANDROID_SDK_DIR}" ]]; then
    log_error "Android SDK directory not found at ${ANDROID_SDK_DIR}. Set ANDROID_SDK_ROOT."
    return 1
  fi
  export ANDROID_SDK_ROOT="${ANDROID_SDK_DIR}"
  export ANDROID_HOME="${ANDROID_SDK_DIR}"

  if [[ ! -d "${ANDROID_SDK_DIR}/platforms/android-36" ]]; then
    log_error "Android SDK platform android-36 not found in ${ANDROID_SDK_DIR}/platforms"
    return 1
  fi

  # 4. Validate Build Tools (prefer 36.0.0 matching Cocos 3.8.8 template)
  local bt_ver="${ANDROID_BUILD_TOOLS_VERSION:-36.0.0}"
  if [[ -d "${ANDROID_SDK_DIR}/build-tools/${bt_ver}" ]]; then
    ANDROID_BUILD_TOOLS_VERSION="${bt_ver}"
  else
    ANDROID_BUILD_TOOLS_VERSION="$(ls -1 "${ANDROID_SDK_DIR}/build-tools" 2>/dev/null | sort -V | tail -n 1 || true)"
  fi
  if [[ -z "${ANDROID_BUILD_TOOLS_VERSION}" ]]; then
    log_error "No Android build-tools found under ${ANDROID_SDK_DIR}/build-tools"
    return 1
  fi
  ANDROID_BUILD_TOOLS_DIR="${ANDROID_SDK_DIR}/build-tools/${ANDROID_BUILD_TOOLS_VERSION}"
  APKSIGNER_BIN="${ANDROID_BUILD_TOOLS_DIR}/apksigner"
  AAPT2_BIN="${ANDROID_BUILD_TOOLS_DIR}/aapt2"
  if [[ ! -x "${APKSIGNER_BIN}" || ! -x "${AAPT2_BIN}" ]]; then
    log_error "apksigner or aapt2 not found under ${ANDROID_BUILD_TOOLS_DIR}"
    return 1
  fi

  # 5. Validate Android NDK (prefer NDK 28+ for 16KB page size support per Cocos 3.8.8 recommendation)
  if [[ -n "${ANDROID_NDK_HOME:-}" && -d "${ANDROID_NDK_HOME}" ]]; then
    ANDROID_NDK_DIR="${ANDROID_NDK_HOME}"
  elif [[ -d "${ANDROID_SDK_DIR}/ndk" ]]; then
    local best_ndk=""
    best_ndk="$(ls -1 "${ANDROID_SDK_DIR}/ndk" 2>/dev/null | grep -E '^28\.' | sort -V | tail -n 1 || true)"
    if [[ -z "${best_ndk}" ]]; then
      best_ndk="$(ls -1 "${ANDROID_SDK_DIR}/ndk" 2>/dev/null | sort -V | tail -n 1 || true)"
    fi
    if [[ -n "${best_ndk}" ]]; then
      ANDROID_NDK_DIR="${ANDROID_SDK_DIR}/ndk/${best_ndk}"
    fi
  fi
  if [[ -z "${ANDROID_NDK_DIR}" || ! -d "${ANDROID_NDK_DIR}" ]]; then
    log_error "Android NDK not found under ${ANDROID_SDK_DIR}/ndk. Install NDK r28+ via Android SDK Manager."
    return 1
  fi
  ANDROID_NDK_VERSION="$(basename "${ANDROID_NDK_DIR}")"
  export ANDROID_NDK_HOME="${ANDROID_NDK_DIR}"

  # 6. Validate CMake 3.22.1 (required by Cocos 3.8.8 Android template)
  local cmake_ver="${ANDROID_CMAKE_VERSION:-3.22.1}"
  ANDROID_CMAKE_BIN="${ANDROID_SDK_DIR}/cmake/${cmake_ver}/bin/cmake"
  if [[ ! -x "${ANDROID_CMAKE_BIN}" ]]; then
    log_error "Android SDK CMake ${cmake_ver} not found at ${ANDROID_CMAKE_BIN}"
    return 1
  fi

  # 7. Optional bundletool (used for AAB validation)
  if command -v bundletool >/dev/null 2>&1; then
    BUNDLETOOL_BIN="$(command -v bundletool)"
  fi

  # 8. Verify FruitIO.scene exists
  if [[ ! -f "${PROJECT_ROOT}/assets/scenes/FruitIO.scene" ]]; then
    log_error "Startup scene missing: ${PROJECT_ROOT}/assets/scenes/FruitIO.scene"
    return 1
  fi

  if [[ ! -f "${INIT_GRADLE_SCRIPT}" ]]; then
    log_error "Gradle signing init script missing: ${INIT_GRADLE_SCRIPT}"
    return 1
  fi

  log_info "Cocos Creator : ${EXPECTED_COCOS_VERSION} (${COCOS_CREATOR_BIN})"
  log_info "JDK           : ${java_ver_line} (${JAVA_HOME})"
  log_info "Android SDK   : ${ANDROID_SDK_DIR} (compile/target API 36)"
  log_info "Build Tools   : ${ANDROID_BUILD_TOOLS_VERSION}"
  log_info "Android NDK   : ${ANDROID_NDK_VERSION} (${ANDROID_NDK_DIR})"
  log_info "CMake         : ${cmake_ver} (${ANDROID_CMAKE_BIN})"
  if [[ -n "${BUNDLETOOL_BIN}" ]]; then
    log_info "bundletool    : ${BUNDLETOOL_BIN}"
  fi
}

validate_cocos_config() {
  local config_file="$1"
  local expected_app_name="$2"
  local expected_app_id="$3"
  local expected_output_name="$4"
  local expected_debug="$5"

  log_step "Validating Cocos build configuration: ${config_file}"
  if [[ ! -f "${config_file}" ]]; then
    log_error "Build config not found: ${config_file}"
    return 1
  fi

  python3 - "${config_file}" "${expected_app_name}" "${expected_app_id}" "${expected_output_name}" "${expected_debug}" <<'PY'
import json, sys

cfg_path, exp_name, exp_id, exp_out, exp_debug_str = sys.argv[1:6]
exp_debug = (exp_debug_str.lower() == "true")

with open(cfg_path, "r", encoding="utf-8") as f:
    cfg = json.load(f)

errors = []
if cfg.get("platform") != "android":
    errors.append(f"platform must be 'android', got {cfg.get('platform')!r}")
if cfg.get("name") != exp_name:
    errors.append(f"name must be {exp_name!r}, got {cfg.get('name')!r}")
if cfg.get("outputName") != exp_out:
    errors.append(f"outputName must be {exp_out!r}, got {cfg.get('outputName')!r}")
if cfg.get("debug") is not exp_debug:
    errors.append(f"debug must be {exp_debug!r}, got {cfg.get('debug')!r}")
if cfg.get("startScene") != "a1f4c820-9b3e-4d1a-8c72-5e1b4f90a210":
    errors.append(f"startScene must remain FruitIO.scene UUID a1f4c820-9b3e-4d1a-8c72-5e1b4f90a210, got {cfg.get('startScene')!r}")

android = cfg.get("packages", {}).get("android", {})
if android.get("packageName") != exp_id:
    errors.append(f"packages.android.packageName must be {exp_id!r}, got {android.get('packageName')!r}")
if android.get("appABIs") != ["arm64-v8a"]:
    errors.append(f"packages.android.appABIs must be ['arm64-v8a'], got {android.get('appABIs')!r}")
if android.get("keystorePassword") or android.get("keystoreAliasPassword"):
    errors.append("Secrets must NEVER be stored inside committed Cocos config JSON files!")

if errors:
    for e in errors:
        print(f"CONFIG ERROR: {e}", file=sys.stderr)
    sys.exit(1)

print(f"Config OK: name={cfg['name']!r}, packageName={android['packageName']!r}, outputName={cfg['outputName']!r}, debug={cfg['debug']}, appABIs={android['appABIs']}")
PY
}

read_keychain_secret() {
  local service="$1"
  local account="$2"
  if command -v security >/dev/null 2>&1; then
    security find-generic-password -s "${service}" -a "${account}" -w 2>/dev/null || true
  fi
}

load_and_validate_signing_credentials() {
  local env_name="$1"         # staging | production
  local default_ks_file="$2"  # fruitopia-staging.jks | fruitopia-production.jks
  local default_alias="$3"    # fruitopia-staging | fruitopia-production
  local keychain_service="$4" # com.fruitopia.android.staging | com.fruitopia.android.production

  log_step "Loading & validating signing credentials (${env_name})"

  # 1. Load optional gitignored local signing env file (only fills unset vars)
  local local_signing_env="${PROJECT_ROOT}/config/android/signing-${env_name}.local.env"
  if [[ -f "${local_signing_env}" ]]; then
    local perms
    perms="$(stat -f '%Lp' "${local_signing_env}" 2>/dev/null || true)"
    if [[ -n "${perms}" && "${perms}" != "600" && "${perms}" != "400" ]]; then
      log_warn "${local_signing_env} has permissions ${perms}; recommend running: chmod 600 '${local_signing_env}'"
    fi
    # Preserve any env vars already explicitly passed by caller
    local pre_ks_path="${FRUITOPIA_KEYSTORE_PATH:-}"
    local pre_ks_alias="${FRUITOPIA_KEYSTORE_ALIAS:-}"
    local pre_ks_pass="${FRUITOPIA_KEYSTORE_PASSWORD:-}"
    local pre_key_pass="${FRUITOPIA_KEY_PASSWORD:-}"
    # shellcheck disable=SC1090
    source "${local_signing_env}"
    [[ -n "${pre_ks_path}" ]] && FRUITOPIA_KEYSTORE_PATH="${pre_ks_path}"
    [[ -n "${pre_ks_alias}" ]] && FRUITOPIA_KEYSTORE_ALIAS="${pre_ks_alias}"
    [[ -n "${pre_ks_pass}" ]] && FRUITOPIA_KEYSTORE_PASSWORD="${pre_ks_pass}"
    [[ -n "${pre_key_pass}" ]] && FRUITOPIA_KEY_PASSWORD="${pre_key_pass}"
  fi

  # 2. Apply defaults for keystore path and alias
  FRUITOPIA_KEYSTORE_PATH="${FRUITOPIA_KEYSTORE_PATH:-${KEYSTORE_DIR_DEFAULT}/${default_ks_file}}"
  FRUITOPIA_KEYSTORE_ALIAS="${FRUITOPIA_KEYSTORE_ALIAS:-${default_alias}}"

  # Verify keystore file exists
  if [[ ! -f "${FRUITOPIA_KEYSTORE_PATH}" ]]; then
    log_error "Keystore file not found: ${FRUITOPIA_KEYSTORE_PATH}"
    log_error "Run './scripts/android/setup-keystores.sh --env ${env_name}' in Terminal to generate it securely."
    return 1
  fi

  # 3. Load passwords from macOS Keychain if not already supplied
  if [[ -z "${FRUITOPIA_KEYSTORE_PASSWORD:-}" ]]; then
    FRUITOPIA_KEYSTORE_PASSWORD="$(read_keychain_secret "${keychain_service}" "keystore-password")"
  fi
  if [[ -z "${FRUITOPIA_KEY_PASSWORD:-}" ]]; then
    FRUITOPIA_KEY_PASSWORD="$(read_keychain_secret "${keychain_service}" "key-password")"
  fi
  if [[ -z "${FRUITOPIA_KEY_PASSWORD:-}" && -n "${FRUITOPIA_KEYSTORE_PASSWORD:-}" ]]; then
    FRUITOPIA_KEY_PASSWORD="${FRUITOPIA_KEYSTORE_PASSWORD}"
  fi

  # 4. Interactive TTY fallback if passwords are still unset
  if [[ -z "${FRUITOPIA_KEYSTORE_PASSWORD:-}" ]]; then
    if [[ -t 0 && -r /dev/tty ]]; then
      printf '[fruitopia-android] Enter %s keystore password (hidden): ' "${env_name}" >/dev/tty
      IFS= read -r -s FRUITOPIA_KEYSTORE_PASSWORD </dev/tty
      printf '\n' >/dev/tty
      if [[ -z "${FRUITOPIA_KEY_PASSWORD:-}" ]]; then
        FRUITOPIA_KEY_PASSWORD="${FRUITOPIA_KEYSTORE_PASSWORD}"
      fi
    else
      log_error "Signing credentials for '${env_name}' not found in environment, macOS Keychain (${keychain_service}), or config/android/signing-${env_name}.local.env."
      log_error "Run './scripts/android/setup-keystores.sh --env ${env_name}' in Terminal to configure Keychain credentials."
      return 1
    fi
  fi

  if [[ -z "${FRUITOPIA_KEYSTORE_PASSWORD:-}" || -z "${FRUITOPIA_KEY_PASSWORD:-}" ]]; then
    log_error "Empty keystore or key password for '${env_name}'."
    return 1
  fi

  export FRUITOPIA_KEYSTORE_PATH
  export FRUITOPIA_KEYSTORE_ALIAS
  export FRUITOPIA_KEYSTORE_PASSWORD
  export FRUITOPIA_KEY_PASSWORD

  # 5. Pre-flight verify keystore + alias + password & extract expected SHA-256 fingerprint
  local ks_info
  if ! ks_info="$(_KS_PASS="${FRUITOPIA_KEYSTORE_PASSWORD}" "${KEYTOOL_BIN}" -list -v \
      -keystore "${FRUITOPIA_KEYSTORE_PATH}" \
      -alias "${FRUITOPIA_KEYSTORE_ALIAS}" \
      -storepass:env _KS_PASS 2>&1)"; then
    log_error "Failed to open keystore '${FRUITOPIA_KEYSTORE_PATH}' with alias '${FRUITOPIA_KEYSTORE_ALIAS}'. Verify password and alias."
    return 1
  fi

  local raw_sha256
  raw_sha256="$(printf '%s\n' "${ks_info}" | sed -nE 's/^[[:space:]]*SHA256:[[:space:]]*([0-9A-Fa-f:]+).*/\1/p' | head -n 1)"
  if [[ -z "${raw_sha256}" ]]; then
    log_error "Could not read SHA-256 certificate fingerprint from keystore '${FRUITOPIA_KEYSTORE_PATH}'."
    return 1
  fi
  EXPECTED_CERT_SHA256="$(normalize_sha256 "${raw_sha256}")"

  log_info "Keystore      : ${FRUITOPIA_KEYSTORE_PATH}"
  log_info "Key alias     : ${FRUITOPIA_KEYSTORE_ALIAS}"
  log_info "Cert SHA-256  : ${raw_sha256}"
}

run_cocos_android_export() {
  local env_name="$1"
  local base_config="$2"
  local build_dir="$3"

  log_step "Running Cocos Creator ${EXPECTED_COCOS_VERSION} CLI build (${env_name})"

  mkdir -p "${PROJECT_ROOT}/build"
  RUNTIME_CONFIG_FILE="${PROJECT_ROOT}/build/.runtime-config-${env_name}.json"

  # Build a temporary runtime config injecting local toolchain paths (never secrets)
  python3 - "${base_config}" "${RUNTIME_CONFIG_FILE}" "${ANDROID_SDK_DIR}" "${ANDROID_NDK_DIR}" "${JAVA_HOME}" <<'PY'
import json, sys

src, dst, sdk, ndk, java_home = sys.argv[1:6]
with open(src, "r", encoding="utf-8") as f:
    cfg = json.load(f)

android = cfg.setdefault("packages", {}).setdefault("android", {})
android["sdkPath"] = sdk
android["ndkPath"] = ndk
android["javaHome"] = java_home
android["keystorePath"] = ""
android["keystorePassword"] = ""
android["keystoreAlias"] = ""
android["keystoreAliasPassword"] = ""

with open(dst, "w", encoding="utf-8") as f:
    json.dump(cfg, f, indent=2)
PY

  # Unset ELECTRON_RUN_AS_NODE so Electron-based terminals do not hijack CocosCreator CLI
  local ec=0
  env -u ELECTRON_RUN_AS_NODE \
    "${COCOS_CREATOR_BIN}" \
    --project "${PROJECT_ROOT}" \
    --build "configPath=${RUNTIME_CONFIG_FILE};stage=build" || ec=$?

  # Cocos Creator 3.x CLI returns exit code 36 on build success
  if [[ "${ec}" -ne 36 ]]; then
    log_error "Cocos Creator CLI build failed with exit code ${ec} (expected 36 for success)."
    return 1
  fi

  local proj_dir="${build_dir}/proj"
  if [[ ! -f "${proj_dir}/gradlew" || ! -f "${proj_dir}/gradle.properties" ]]; then
    log_error "Expected Gradle project files missing in ${proj_dir}"
    return 1
  fi

  # Harden generated gradle.properties:
  # - Remove any default Cocos debug keystore properties so Gradle never falls back to it
  # - Ensure PROP_NDK_VERSION matches the validated NDK
  python3 - "${proj_dir}/gradle.properties" "${ANDROID_NDK_VERSION}" <<'PY'
import re, sys

prop_file, ndk_ver = sys.argv[1:3]
with open(prop_file, "r", encoding="utf-8") as f:
    lines = f.readlines()

out = []
ndk_set = False
for line in lines:
    if re.match(r'^\s*(RELEASE_STORE_FILE|RELEASE_STORE_PASSWORD|RELEASE_KEY_ALIAS|RELEASE_KEY_PASSWORD)\s*=', line):
        continue
    if re.match(r'^\s*PROP_NDK_VERSION\s*=', line):
        out.append(f"PROP_NDK_VERSION={ndk_ver}\n")
        ndk_set = True
    else:
        out.append(line)

if not ndk_set:
    out.append(f"\nPROP_NDK_VERSION={ndk_ver}\n")

with open(prop_file, "w", encoding="utf-8") as f:
    f.writelines(out)
PY

  # Ensure local.properties points to validated Android SDK
  printf 'sdk.dir=%s\n' "${ANDROID_SDK_DIR}" > "${proj_dir}/local.properties"
  chmod +x "${proj_dir}/gradlew"

  log_info "Cocos Creator Android export succeeded -> ${build_dir}"
}

detect_gradle_app_module() {
  local settings_gradle="$1"
  local mod=""
  if [[ -f "${settings_gradle}" ]]; then
    mod="$(sed -nE "s/^[[:space:]]*project\(':app'\)\.name[[:space:]]*=[[:space:]]*[\"']([^\"']+)[\"'].*/\1/p" "${settings_gradle}" | head -n 1)"
  fi
  if [[ -z "${mod}" ]]; then
    mod="app"
  fi
  printf '%s' "${mod}"
}

run_gradle_build() {
  local build_dir="$1"
  local sign_target="$2"       # debug | release
  local expected_app_id="$3"
  shift 3
  local gradle_tasks=("$@")

  local proj_dir="${build_dir}/proj"
  if [[ ! -x "${proj_dir}/gradlew" ]]; then
    log_error "Gradle wrapper not found or not executable: ${proj_dir}/gradlew"
    return 1
  fi

  log_step "Compiling & signing Android artifact(s) via Gradle: ${gradle_tasks[*]}"

  local daemon_flag="--no-daemon"
  if [[ "${FRUITOPIA_GRADLE_DAEMON:-false}" == "true" ]]; then
    daemon_flag="--daemon"
  fi

  (
    cd "${proj_dir}"
    FRUITOPIA_REQUIRE_SIGNING="true" \
    FRUITOPIA_SIGN_TARGET="${sign_target}" \
    FRUITOPIA_APPLICATION_ID="${expected_app_id}" \
    ./gradlew \
      --init-script "${INIT_GRADLE_SCRIPT}" \
      -PPROP_NDK_VERSION="${ANDROID_NDK_VERSION}" \
      "${daemon_flag}" \
      "${gradle_tasks[@]}"
  )
}

verify_apk_artifact() {
  local apk_path="$1"
  local expected_pkg="$2"
  local expected_label="$3"
  local expect_debuggable="$4" # true | false

  log_step "Verifying APK artifact and signature: ${apk_path}"

  if [[ ! -s "${apk_path}" ]]; then
    log_error "APK not found or empty: ${apk_path}"
    return 1
  fi

  # 1. Verify APK signature with apksigner
  local verify_out
  if ! verify_out="$("${APKSIGNER_BIN}" verify --verbose --print-certs "${apk_path}" 2>&1)"; then
    log_error "apksigner verification FAILED for ${apk_path}:"
    printf '%s\n' "${verify_out}" >&2
    return 1
  fi

  local apk_sha256
  apk_sha256="$(printf '%s\n' "${verify_out}" | sed -nE 's/.*Signer #1 certificate SHA-256 digest:[[:space:]]*([0-9a-fA-F]+).*/\1/p' | head -n 1)"
  apk_sha256="$(normalize_sha256 "${apk_sha256}")"
  if [[ -z "${apk_sha256}" ]]; then
    log_error "Could not extract Signer #1 SHA-256 digest from apksigner output."
    return 1
  fi
  if [[ "${apk_sha256}" != "${EXPECTED_CERT_SHA256}" ]]; then
    log_error "APK certificate SHA-256 mismatch!"
    log_error "  Expected keystore : ${EXPECTED_CERT_SHA256}"
    log_error "  Actual APK signer : ${apk_sha256}"
    return 1
  fi

  # 2. Inspect APK manifest metadata via aapt2
  local badging
  badging="$("${AAPT2_BIN}" dump badging "${apk_path}")"

  local actual_pkg actual_label actual_abi has_debuggable
  actual_pkg="$(sed -nE "s/^package: name='([^']+)'.*/\1/p" <<< "${badging}" | head -n 1)"
  actual_label="$(sed -nE "s/^application-label:'([^']+)'.*/\1/p" <<< "${badging}" | head -n 1)"
  actual_abi="$(sed -nE "s/^native-code:[[:space:]]*(.*)/\1/p" <<< "${badging}" | head -n 1)"
  if grep -q '^application-debuggable$' <<< "${badging}"; then
    has_debuggable="true"
  else
    has_debuggable="false"
  fi

  if [[ "${actual_pkg}" != "${expected_pkg}" ]]; then
    log_error "APK package mismatch: expected '${expected_pkg}', got '${actual_pkg}'"
    return 1
  fi
  if [[ "${actual_label}" != "${expected_label}" ]]; then
    log_error "APK app label mismatch: expected '${expected_label}', got '${actual_label}'"
    return 1
  fi
  if [[ "${has_debuggable}" != "${expect_debuggable}" ]]; then
    log_error "APK debuggable flag mismatch: expected '${expect_debuggable}', got '${has_debuggable}'"
    return 1
  fi
  if [[ "${actual_abi}" != "'arm64-v8a'" ]]; then
    log_error "APK native ABI mismatch: expected only 'arm64-v8a', got '${actual_abi}'"
    return 1
  fi

  # 3. Verify startup scene inside packaged Cocos settings.json
  local launch_scene
  launch_scene="$(python3 - "${apk_path}" <<'PY'
import json, sys, zipfile
with zipfile.ZipFile(sys.argv[1], "r") as zf:
    for cand in ("assets/src/settings.json", "assets/data/src/settings.json"):
        if cand in zf.namelist():
            data = json.loads(zf.read(cand).decode("utf-8"))
            print(data.get("launch", {}).get("launchScene", ""))
            break
PY
)"
  if [[ "${launch_scene}" != "db://assets/scenes/FruitIO.scene" ]]; then
    log_error "APK launch scene mismatch: expected 'db://assets/scenes/FruitIO.scene', got '${launch_scene:-<missing>}'"
    return 1
  fi

  local apk_size
  apk_size="$(du -h "${apk_path}" | awk '{print $1}')"
  log_info "APK verified OK:"
  log_info "  Path         : ${apk_path} (${apk_size})"
  log_info "  Package ID   : ${actual_pkg}"
  log_info "  App Name     : ${actual_label}"
  log_info "  Debuggable   : ${has_debuggable}"
  log_info "  Native ABIs  : ${actual_abi}"
  log_info "  Launch Scene : ${launch_scene}"
  log_info "  Signer SHA256: ${apk_sha256}"
}

verify_aab_artifact() {
  local aab_path="$1"
  local expected_pkg="$2"
  local expected_label="$3"

  log_step "Verifying AAB artifact and signature: ${aab_path}"

  if [[ ! -s "${aab_path}" ]]; then
    log_error "AAB not found or empty: ${aab_path}"
    return 1
  fi

  # 1. Verify JAR signature on AAB
  local js_out
  if ! js_out="$("${JARSIGNER_BIN}" -verify "${aab_path}" 2>&1)"; then
    log_error "jarsigner verification FAILED for ${aab_path}:"
    printf '%s\n' "${js_out}" >&2
    return 1
  fi
  if [[ "${js_out}" != *"jar verified."* ]]; then
    log_error "jarsigner did not report 'jar verified.' for ${aab_path}"
    return 1
  fi

  # 2. Verify signing certificate fingerprint matches production keystore
  local cert_out aab_sha256
  cert_out="$("${KEYTOOL_BIN}" -printcert -jarfile "${aab_path}" 2>&1)"
  aab_sha256="$(sed -nE 's/^[[:space:]]*SHA256:[[:space:]]*([0-9A-Fa-f:]+).*/\1/p' <<< "${cert_out}" | head -n 1)"
  aab_sha256="$(normalize_sha256 "${aab_sha256}")"
  if [[ -z "${aab_sha256}" || "${aab_sha256}" != "${EXPECTED_CERT_SHA256}" ]]; then
    log_error "AAB certificate SHA-256 mismatch!"
    log_error "  Expected keystore : ${EXPECTED_CERT_SHA256}"
    log_error "  Actual AAB signer : ${aab_sha256:-<none>}"
    return 1
  fi

  # 3. Validate bundle structure & manifest with bundletool if installed
  if [[ -n "${BUNDLETOOL_BIN}" ]]; then
    "${BUNDLETOOL_BIN}" validate --bundle="${aab_path}" >/dev/null
    local manifest_xml
    manifest_xml="$("${BUNDLETOOL_BIN}" dump manifest --bundle="${aab_path}")"
    if [[ "${manifest_xml}" != *"package=\"${expected_pkg}\""* ]]; then
      log_error "AAB manifest package mismatch (expected ${expected_pkg})"
      return 1
    fi
    if [[ "${manifest_xml}" == *'android:debuggable="true"'* ]]; then
      log_error "AAB manifest has android:debuggable=\"true\" in Production build!"
      return 1
    fi
  else
    log_warn "bundletool not found; skipped deep AAB manifest inspection (install via: brew install bundletool)."
  fi

  local aab_size
  aab_size="$(du -h "${aab_path}" | awk '{print $1}')"
  log_info "AAB verified OK:"
  log_info "  Path         : ${aab_path} (${aab_size})"
  log_info "  Package ID   : ${expected_pkg}"
  log_info "  App Name     : ${expected_label}"
  log_info "  Debuggable   : false"
  log_info "  Signer SHA256: ${aab_sha256}"
}
