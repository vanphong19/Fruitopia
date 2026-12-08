# Fruitopia — Android Build & Signing Guide (macOS)

This document covers the complete Android build, signing, verification, and release workflow for **Fruitopia** using **Cocos Creator 3.8.8** on macOS.

---

## 1. Environment & Compatible Toolchain

The build scripts automatically detect and validate the following toolchain on macOS (Apple Silicon / Intel):

| Component | Required / Configured Version | Local Path (Detected) |
| :--- | :--- | :--- |
| **Cocos Creator** | `3.8.8` (matches `package.json`) | `/Applications/Cocos/Creator/3.8.8/CocosCreator.app` |
| **JDK** | OpenJDK `17` (`17.0.20.1` arm64) | `/opt/homebrew/Cellar/openjdk@17/17.0.20.1/libexec/openjdk.jdk/Contents/Home` |
| **Android SDK** | Compile / Target API `36`, Min API `21` | `~/Library/Android/sdk` |
| **Build Tools** | `36.0.0` (`apksigner`, `aapt2`) | `~/Library/Android/sdk/build-tools/36.0.0` |
| **Android NDK** | `28.2.13676358` (r28c, 16KB page size compliant; fallback `27.0.12077973`) | `~/Library/Android/sdk/ndk/28.2.13676358` |
| **CMake / Ninja** | `3.22.1` (exact version used by Cocos 3.8.8 template) | `~/Library/Android/sdk/cmake/3.22.1/bin/` |
| **Gradle** | Wrapper `8.11.1` / AGP `8.10.1` | Generated per build under `build/android-*/proj/gradlew` |
| **bundletool** | `1.18.3` (optional, for deep AAB verification) | `/opt/homebrew/bin/bundletool` |

To override any local tool path on another machine without modifying tracked files:

```bash
cp config/android/local-toolchain.env.example config/android/local-toolchain.local.env
chmod 600 config/android/local-toolchain.local.env
```

`*.local.env` is ignored by `.gitignore`.

---

## 2. Build Environments

Both environments build from the **same Fruitopia Cocos Creator source project**, preserve `FruitIO.scene` as the startup scene, lock orientation to **portrait**, target **`arm64-v8a`**, and can be installed **side-by-side on the same Android device**.

| Setting | Staging | Production |
| :--- | :--- | :--- |
| **App Name** | `Fruitopia Staging` | `Fruitopia` |
| **Application ID** | `com.fruitopia.game.staging` | `com.fruitopia.game` |
| **Startup Scene** | `db://assets/scenes/FruitIO.scene` | `db://assets/scenes/FruitIO.scene` |
| **ABI** | `arm64-v8a` | `arm64-v8a` |
| **Debugging (`debuggable`)** | Enabled (`true`) | Disabled (`false`) |
| **Cocos Build Config** | `config/android/staging.json` | `config/android/production.json` |
| **Build Output Dir** | `build/android-staging` | `build/android-production` |
| **Output Artifacts** | `build/android-staging/outputs/fruitopia-staging.apk` | `build/android-production/outputs/fruitopia-production.apk`<br>`build/android-production/outputs/fruitopia-production.aab` |
| **Keystore File** | `keystores/android/fruitopia-staging.jks` *(gitignored)* | `keystores/android/fruitopia-production.jks` *(gitignored)* |
| **Key Alias** | `fruitopia-staging` | `fruitopia-production` |
| **Keychain Service** | `com.fruitopia.android.staging` | `com.fruitopia.android.production` |

---

## 3. Keystore Generation & Secure Credential Setup

Keystores are stored in the **gitignored** project directory `keystores/android/` (`chmod 700` on directory, `chmod 600` on each `.jks` file). You can override the directory anytime via `FRUITOPIA_KEYSTORE_DIR`.

Run the interactive setup script directly in macOS **Terminal** (never paste passwords into chat or shell command arguments):

```bash
# Generate both Staging and Production keystores (RSA 2048-bit, 10,000 days)
# and store passwords securely in macOS Keychain:
./scripts/android/setup-keystores.sh

# Or configure one environment at a time:
./scripts/android/setup-keystores.sh --env staging
./scripts/android/setup-keystores.sh --env production
```

What `setup-keystores.sh` guarantees:
- Creates independent **RSA 2048-bit** (`SHA256withRSA`, PKCS12) keystores with **10,000 days** validity.
- **Never overwrites** an existing keystore. If a `.jks` already exists, it skips generation and optionally lets you verify and save its password into macOS Keychain.
- Reads passwords silently from `/dev/tty` (`read -s`), passes them to `keytool` via `-storepass:env` / `-keypass:env` (never on CLI args), and writes them to macOS Keychain via `security -i` stdin hex mode (never visible in `ps`).

### How Signing Credentials Are Loaded at Build Time

The build scripts never store passwords in Cocos Creator config files or `gradle.properties`. At build time, `scripts/android/common.sh` loads signing credentials in this priority order and passes them to Gradle strictly via in-memory environment variables read by `scripts/android/android-signing.init.gradle`:

1. **Environment variables** (ideal for CI/CD):
   - `FRUITOPIA_KEYSTORE_PATH`
   - `FRUITOPIA_KEYSTORE_ALIAS`
   - `FRUITOPIA_KEYSTORE_PASSWORD`
   - `FRUITOPIA_KEY_PASSWORD`
2. **macOS Keychain** (recommended for local macOS builds):
   - Staging service: `com.fruitopia.android.staging` (`keystore-password`, `key-password`)
   - Production service: `com.fruitopia.android.production` (`keystore-password`, `key-password`)
3. **Gitignored local signing file** (optional fallback):
   - Copy `config/android/signing-staging.env.example` → `config/android/signing-staging.local.env` (`chmod 600`)
   - Copy `config/android/signing-production.env.example` → `config/android/signing-production.local.env` (`chmod 600`)
4. **Interactive Terminal prompt** (if running interactively in a TTY and passwords are not yet stored).

---

## 4. Build Commands

### Staging Build (Debuggable, Signed APK)

```bash
./scripts/android/build-staging.sh
```

Output:
- `build/android-staging/outputs/fruitopia-staging.apk`

### Production Build (Non-Debuggable, Release-Signed APK + AAB)

```bash
./scripts/android/build-production.sh
```

Outputs:
- `build/android-production/outputs/fruitopia-production.apk`
- `build/android-production/outputs/fruitopia-production.aab`

### Useful Script Flags & Overrides

Both `build-staging.sh` and `build-production.sh` support:

```bash
# Validate toolchain, Cocos config, and signing credentials without building
./scripts/android/build-staging.sh --validate-only
./scripts/android/build-production.sh --validate-only

# Validate toolchain and Cocos config only (does not require keystore credentials)
./scripts/android/build-production.sh --validate-config-only

# Re-run Gradle compile/sign/verify without re-exporting Cocos Creator assets
./scripts/android/build-staging.sh --skip-cocos

# Clean environment build directory before rebuilding
./scripts/android/build-staging.sh --clean

# Override versionCode / versionName for a release
FRUITOPIA_VERSION_CODE=2 FRUITOPIA_VERSION_NAME="1.0.1" ./scripts/android/build-production.sh
```

### Installing Both Apps Side-by-Side on an Android Device

Because Staging (`com.fruitopia.game.staging`) and Production (`com.fruitopia.game`) have distinct Application IDs, distinct display names, and independent signing keys, both can be installed simultaneously:

```bash
adb install -r build/android-staging/outputs/fruitopia-staging.apk
adb install -r build/android-production/outputs/fruitopia-production.apk
```

---

## 5. Automated Artifact & Certificate Verification

Every build script automatically verifies its outputs before reporting `SUCCESS`:

- **APK (`apksigner` + `aapt2`)**:
  - Verifies APK signature schemes (v1/v2/v3) via `apksigner verify --verbose --print-certs`.
  - Confirms Signer #1 SHA-256 fingerprint matches the expected keystore (`fruitopia-staging.jks` or `fruitopia-production.jks`).
  - Confirms `package`, `application-label`, `application-debuggable` (`true` for Staging, `false` for Production), `arm64-v8a` native ABI, and startup scene (`db://assets/scenes/FruitIO.scene`).
- **AAB (`jarsigner` + `keytool` + `bundletool`)**:
  - Verifies JAR signature (`jarsigner -verify`) and confirms SHA-256 certificate matches `fruitopia-production.jks`.
  - Validates bundle structure (`bundletool validate`) and manifest (`package="com.fruitopia.game"`, `debuggable` disabled).

Manual inspection commands if needed:

```bash
# Inspect APK signing certificate
~/Library/Android/sdk/build-tools/36.0.0/apksigner verify --verbose --print-certs \
  build/android-staging/outputs/fruitopia-staging.apk

# Inspect APK metadata
~/Library/Android/sdk/build-tools/36.0.0/aapt2 dump badging \
  build/android-staging/outputs/fruitopia-staging.apk | grep -E 'package:|application-label:|application-debuggable|native-code:'

# Inspect Production AAB certificate
keytool -printcert -jarfile build/android-production/outputs/fruitopia-production.aab
```

---

## 6. Keystore Backup & Security Policy

> **CRITICAL:** If you lose `fruitopia-production.jks` or its password, you cannot publish updates signed with that key directly (though Google Play App Signing allows upload-key reset via Play Console support, which causes release delays).

1. **Back up immediately after generation**:
   - Store encrypted copies of `keystores/android/fruitopia-production.jks` and `keystores/android/fruitopia-staging.jks` in at least two independent secure locations (e.g., team password manager vault such as 1Password/Bitwarden + offline encrypted drive).
   - Store the keystore passwords, aliases, and SHA-256 fingerprints in the password manager alongside the files.
2. **Never commit secrets or keystores**:
   - `.gitignore` excludes `keystores/`, `*.jks`, `*.keystore`, `*.p12`, `*.pfx`, `*.pepk`, `*.pem`, `*.key`, `config/android/*.local.env`, `*.local.env`, `local.properties`, `signing.properties`, `keystore.properties`, `*.apk`, `*.aab`, `build/`, and `native/`.
   - Be careful when running destructive repo commands like `git clean -fdx` (which removes gitignored directories including `keystores/`).
3. **Restrict local file permissions**:
   - `chmod 700 keystores/android`
   - `chmod 600 keystores/android/*.jks`
4. **Google Play App Signing**:
   - When uploading `fruitopia-production.aab` to Google Play Console for the first time, opt into **Play App Signing** so `fruitopia-production.jks` acts as your upload key and Google manages the app signing key.

---

## 7. Troubleshooting

### `CocosCreator: bad option: --project`
- **Cause:** Running inside an Electron-based IDE terminal (VS Code, Antigravity, Cursor) where `ELECTRON_RUN_AS_NODE=1` is exported in the shell environment.
- **Fix:** The build scripts automatically invoke Cocos Creator with `env -u ELECTRON_RUN_AS_NODE`. If running Cocos CLI manually, always prefix with `env -u ELECTRON_RUN_AS_NODE`.

### Cocos Creator CLI returns exit code `36`
- **Cause:** In Cocos Creator 3.x, exit code `36` means **build succeeded** (exit codes `32`/`34` indicate parameter or build errors). `scripts/android/common.sh` checks explicitly for `36`.

### `Keystore file not found` or `Signing credentials not found`
- **Fix:** Run `./scripts/android/setup-keystores.sh` in Terminal to generate the missing keystore(s) and save credentials to macOS Keychain.

### macOS Keychain prompts repeatedly or denies access
- **Fix:** Re-save the Keychain entry using `./scripts/android/setup-keystores.sh --env <staging|production>` (it configures `-T /usr/bin/security`), or unlock the login keychain (`security unlock-keychain login.keychain-db`) in SSH/headless sessions.

### Gradle fails with `Unsupported class file major version` or Java version mismatch
- **Cause:** AGP `8.10.1` + Gradle `8.11.1` require JDK 17+.
- **Fix:** Ensure OpenJDK 17 is installed (`brew install openjdk@17`) and `JAVA_HOME` resolves to JDK 17 (`/usr/libexec/java_home -v 17`).

### CMake `3.22.1` or NDK not found
- **Fix:** Install via Android SDK Manager:
  ```bash
  ~/Library/Android/sdk/cmdline-tools/latest/bin/sdkmanager \
    "platforms;android-36" \
    "build-tools;36.0.0" \
    "cmake;3.22.1" \
    "ndk;28.2.13676358"
  ```

### First native build is slow (3–6 minutes)
- **Cause:** The first Android build compiles the Cocos Creator 3.8.8 C++ engine (`~700` translation units) for `arm64-v8a` via NDK Clang + CMake/Ninja. Subsequent incremental builds reuse CMake object caches under `build/android-*/proj/build/`.
