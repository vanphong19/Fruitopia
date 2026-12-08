#!/usr/bin/env bash
set -euo pipefail

# Build, sign, and verify Fruitopia Production Android APK and AAB.
#
# Production specification:
#   - App name       : Fruitopia
#   - Application ID : com.fruitopia.game
#   - Keystore       : keystores/android/fruitopia-production.jks
#   - Key alias      : fruitopia-production
#   - Build output   : build/android-production
#   - Output formats : APK and AAB (release signed, non-debuggable, arm64-v8a)

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=scripts/android/common.sh
source "${SCRIPT_DIR}/common.sh"

ENV_NAME="production"
APP_NAME="Fruitopia"
APP_ID="com.fruitopia.game"
KEYSTORE_FILENAME="fruitopia-production.jks"
KEY_ALIAS="fruitopia-production"
KEYCHAIN_SERVICE="com.fruitopia.android.production"
CONFIG_FILE="${PROJECT_ROOT}/config/android/production.json"
BUILD_OUTPUT_DIR="${PROJECT_ROOT}/build/android-production"

SKIP_COCOS="false"
CLEAN_BUILD="false"
VALIDATE_ONLY="false"
VALIDATE_CONFIG_ONLY="false"

usage() {
  cat <<'EOF'
Usage: ./scripts/android/build-production.sh [options]

Options:
  --skip-cocos            Skip Cocos Creator CLI export and only run Gradle compile/sign/verify
  --clean                 Remove build/android-production before building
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
validate_cocos_config "${CONFIG_FILE}" "${APP_NAME}" "${APP_ID}" "android-production" "false"

if [[ "${VALIDATE_CONFIG_ONLY}" == "true" ]]; then
  log_step "Production toolchain & config validation PASSED (signing credentials check skipped)."
  exit 0
fi

load_and_validate_signing_credentials "${ENV_NAME}" "${KEYSTORE_FILENAME}" "${KEY_ALIAS}" "${KEYCHAIN_SERVICE}"

if [[ "${VALIDATE_ONLY}" == "true" ]]; then
  log_step "Production configuration and signing validation PASSED."
  exit 0
fi

if [[ "${CLEAN_BUILD}" == "true" && -d "${BUILD_OUTPUT_DIR}" ]]; then
  log_step "Cleaning previous Production build directory: ${BUILD_OUTPUT_DIR}"
  rm -rf "${BUILD_OUTPUT_DIR}"
fi

if [[ "${SKIP_COCOS}" != "true" ]]; then
  run_cocos_android_export "${ENV_NAME}" "${CONFIG_FILE}" "${BUILD_OUTPUT_DIR}"
else
  log_info "Skipping Cocos Creator export (--skip-cocos)."
fi

APP_MODULE="$(detect_gradle_app_module "${BUILD_OUTPUT_DIR}/proj/settings.gradle")"
run_gradle_build "${BUILD_OUTPUT_DIR}" "release" "${APP_ID}" ":${APP_MODULE}:assembleRelease" ":${APP_MODULE}:bundleRelease"

GRADLE_APK="${BUILD_OUTPUT_DIR}/proj/build/${APP_MODULE}/outputs/apk/release/${APP_MODULE}-release.apk"
GRADLE_AAB="${BUILD_OUTPUT_DIR}/proj/build/${APP_MODULE}/outputs/bundle/release/${APP_MODULE}-release.aab"
FINAL_DIR="${BUILD_OUTPUT_DIR}/outputs"
FINAL_APK="${FINAL_DIR}/fruitopia-production.apk"
FINAL_AAB="${FINAL_DIR}/fruitopia-production.aab"

if [[ ! -f "${GRADLE_APK}" ]]; then
  log_error "Expected Gradle Release APK not found at ${GRADLE_APK}"
  exit 1
fi
if [[ ! -f "${GRADLE_AAB}" ]]; then
  log_error "Expected Gradle Release AAB not found at ${GRADLE_AAB}"
  exit 1
fi

mkdir -p "${FINAL_DIR}"
cp -f "${GRADLE_APK}" "${FINAL_APK}"
cp -f "${GRADLE_AAB}" "${FINAL_AAB}"

verify_apk_artifact "${FINAL_APK}" "${APP_ID}" "${APP_NAME}" "false"
verify_aab_artifact "${FINAL_AAB}" "${APP_ID}" "${APP_NAME}"

echo ""
echo "============================================================"
echo " BUILD STATUS : SUCCESS (Production)"
echo " App Name     : ${APP_NAME}"
echo " App ID       : ${APP_ID}"
echo " Output APK   : ${FINAL_APK}"
echo " Output AAB   : ${FINAL_AAB}"
echo " Gradle APK   : ${GRADLE_APK}"
echo " Gradle AAB   : ${GRADLE_AAB}"
echo "============================================================"
