#!/usr/bin/env bash
# SPDX-License-Identifier: Apache-2.0
# Monta o APK do Cialai Broto para Android: o serviço Go de cada ABI, a janela
# do apps/broto com a ponte do Android e o app de apps/broto-android.
#
# Uso: tools/broto/build-android.sh SAIDA [--release] [--version X.Y.Z]
#
# SAIDA recebe tudo o que é gerado, inclusive o build do Gradle. O release
# exige CIALAI_BROTO_ANDROID_KEYSTORE, CIALAI_BROTO_KEYSTORE_PASSWORD e
# CIALAI_BROTO_KEY_ALIAS; sem --release sai um APK de depuração.
set -euo pipefail

root=$(cd "$(dirname "$0")/../.." && pwd)
out=${1:?informe a pasta de saída}
shift
variant=debug
version=
while [ $# -gt 0 ]; do
  case "$1" in
    --release) variant=release ;;
    --version) version=${2:?informe a versão}; shift ;;
    *) echo "opção desconhecida: $1" >&2; exit 2 ;;
  esac
  shift
done
mkdir -p "$out"
out=$(cd "$out" && pwd)

if [ -z "$version" ]; then
  version=$(git -C "$root" describe --tags --match 'broto-v*' --abbrev=0 2>/dev/null | sed 's/^broto-v//')
fi
if ! printf '%s' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "versão inválida: '$version'" >&2
  exit 2
fi
IFS=. read -r major minor patch <<EOF
$version
EOF
version_code=$((major * 10000 + minor * 100 + patch))

: "${ANDROID_HOME:?defina ANDROID_HOME}"
if [ -z "${ANDROID_NDK_HOME:-}" ]; then
  ANDROID_NDK_HOME=$(ls -d "$ANDROID_HOME"/ndk/* 2>/dev/null | sort -V | tail -1)
fi
[ -d "$ANDROID_NDK_HOME" ] || { echo "NDK não encontrado em $ANDROID_HOME/ndk" >&2; exit 2; }
export ANDROID_HOME ANDROID_NDK_HOME
if [ -z "${JAVA_HOME:-}" ] && [ -x /usr/libexec/java_home ]; then
  JAVA_HOME=$(/usr/libexec/java_home -v 17)
  export JAVA_HOME
fi
case "$(uname -s)" in
  Darwin) host_tag=darwin-x86_64 ;;
  Linux) host_tag=linux-x86_64 ;;
  *) echo "sistema de build sem suporte" >&2; exit 2 ;;
esac
toolchain="$ANDROID_NDK_HOME/toolchains/llvm/prebuilt/$host_tag/bin"
# API 26 é o minSdk do app.
api=26
abis=${CIALAI_BROTO_ANDROID_ABIS:-arm64-v8a armeabi-v7a x86_64}

# O Go puro não resolve DNS no Android; com CGO ele usa o resolvedor do sistema.
for abi in $abis; do
  goarm=
  case "$abi" in
    arm64-v8a) goarch=arm64; cc=aarch64-linux-android$api-clang ;;
    armeabi-v7a) goarch=arm; goarm=7; cc=armv7a-linux-androideabi$api-clang ;;
    x86_64) goarch=amd64; cc=x86_64-linux-android$api-clang ;;
    *) echo "ABI sem suporte: $abi" >&2; exit 2 ;;
  esac
  echo "serviço Go para $abi"
  mkdir -p "$out/jniLibs/$abi"
  (cd "$root/packages/tunnel-core" && CGO_ENABLED=1 GOOS=android GOARCH=$goarch GOARM=$goarm CC="$toolchain/$cc" \
    go build -trimpath -mod=readonly -ldflags='-s -w' -o "$out/jniLibs/$abi/libcialai_broto.so" ./cmd/cialai-broto)
done

echo "janela"
(cd "$root" && CIALAI_BROTO_ANDROID_WEB_OUT="$out/assets/web" npx --no-install vite build --config apps/broto-android/web/vite.config.mjs --logLevel warn)

echo "APK $variant $version"
task=assembleDebug
props=()
if [ "$variant" = release ]; then
  task=assembleRelease
  : "${CIALAI_BROTO_ANDROID_KEYSTORE:?defina CIALAI_BROTO_ANDROID_KEYSTORE para o release}"
  props+=("-PbrotoKeystore=$CIALAI_BROTO_ANDROID_KEYSTORE")
fi
(cd "$root/apps/broto-android" && CIALAI_BROTO_ANDROID_BUILD_DIR="$out/gradle" ./gradlew --no-daemon --quiet ":app:$task" \
  "-PbrotoJniLibs=$out/jniLibs" "-PbrotoWebAssets=$out/assets" "-PbrotoVersion=$version" "-PbrotoVersionCode=$version_code" ${props[@]+"${props[@]}"})

apk=$(ls "$out/gradle/app/outputs/apk/$variant"/*.apk | head -1)
# Um "[ ] && echo" aqui devolveria erro no release e o set -e pararia sem aviso.
suffix=""
if [ "$variant" = debug ]; then suffix="-debug"; fi
final="$out/Cialai_Broto_${version}_android${suffix}.apk"
cp "$apk" "$final"
echo "$final"
shasum -a 256 "$final"
