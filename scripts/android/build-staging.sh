#!/usr/bin/env bash
set -euo pipefail

# Build, sign, and verify Fruitopia Staging Android APK.
#
# Staging specification:
#   - App name       : Fruitopia Staging
#   - Application ID : com.fruitopia.game.staging
#   - Keystore       : keystores/android/fruitopia-staging.jks
#   - Key alias      : fruitopia-staging
#   - Build output   : build/android-staging
#   - Output format  : APK (debuggable, arm64-v8a)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/android/common.sh
source "${SCRIPT_DIR}/common.sh"

ENV_NAME="staging"
APP_NAME="Fruitopia Staging"
APP_ID="com.fruitopia.game.staging"
KEYSTORE_FILENAME="fruitopia-staging.jks"
KEY_ALIAS="fruitopia-staging"
KEYCHAIN_SERVICE="com.fruitopia.android.staging"
CONFIG_FILE="${PROJECT_ROOT}/config/android/staging.json"
BUILD_OUTPUT_DIR="${PROJECT_ROOT}/build/android-staging"

SKIP_COCOS="false"
CLEAN_BUILD="false"
VALIDATE_ONLY="false"
VALIDATE_CONFIG_ONLY="false"

usage() {
  cat <<'EOF'
Usage: ./scripts/android/build-staging.sh [options]

Options:
  --skip-cocos            Skip Cocos Creator CLI export and only run Gradle compile/sign/verify
  --clean                 Remove build/android-staging before building
  --validate-only         Validate toolchain, config, and signing credentials without building
  --validate-config-only  Validate toolchain and config without requiring signing credentials
  -h, --help              Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --skip-cocos)
      SKIP_COCOS="true"
      shift
      ;;
    --clean)
      CLEAN_BUILD="true"
      shift
      ;;
    --validate-only)
      VALIDATE_ONLY="true"
      shift
      ;;
    --validate-config-only)
      VALIDATE_CONFIG_ONLY="true"
      shift
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      log_error "Unknown option: $1"
      usage >&2
      exit 1
      ;;
  esac
done

detect_and_validate_environment
validate_cocos_config "${CONFIG_FILE}" "${APP_NAME}" "${APP_ID}" "android-staging" "true"

if [[ "${VALIDATE_CONFIG_ONLY}" == "true" ]]; then
  log_step "Staging toolchain & config validation PASSED (signing credentials check skipped)."
  exit 0
fi

load_and_validate_signing_credentials "${ENV_NAME}" "${KEYSTORE_FILENAME}" "${KEY_ALIAS}" "${KEYCHAIN_SERVICE}"

if [[ "${VALIDATE_ONLY}" == "true" ]]; then
  log_step "Staging configuration and signing validation PASSED."
  exit 0
fi

if [[ "${CLEAN_BUILD}" == "true" && -d "${BUILD_OUTPUT_DIR}" ]]; then
  log_step "Cleaning previous Staging build directory: ${BUILD_OUTPUT_DIR}"
  rm -rf "${BUILD_OUTPUT_DIR}"
fi

if [[ "${SKIP_COCOS}" != "true" ]]; then
  run_cocos_android_export "${ENV_NAME}" "${CONFIG_FILE}" "${BUILD_OUTPUT_DIR}"
else
  log_info "Skipping Cocos Creator export (--skip-cocos)."
fi

APP_MODULE="$(detect_gradle_app_module "${BUILD_OUTPUT_DIR}/proj/settings.gradle")"
run_gradle_build "${BUILD_OUTPUT_DIR}" "debug" "${APP_ID}" ":${APP_MODULE}:assembleDebug"

GRADLE_APK="${BUILD_OUTPUT_DIR}/proj/build/${APP_MODULE}/outputs/apk/debug/${APP_MODULE}-debug.apk"
FINAL_DIR="${BUILD_OUTPUT_DIR}/outputs"
FINAL_APK="${FINAL_DIR}/fruitopia-staging.apk"

if [[ ! -f "${GRADLE_APK}" ]]; then
  log_error "Expected Gradle APK not found at ${GRADLE_APK}"
  exit 1
fi

mkdir -p "${FINAL_DIR}"
cp -f "${GRADLE_APK}" "${FINAL_APK}"

verify_apk_artifact "${FINAL_APK}" "${APP_ID}" "${APP_NAME}" "true"

echo ""
echo "============================================================"
echo " BUILD STATUS : SUCCESS (Staging)"
echo " App Name     : ${APP_NAME}"
echo " App ID       : ${APP_ID}"
echo " Output APK   : ${FINAL_APK}"
echo " Gradle APK   : ${GRADLE_APK}"
echo "============================================================"
