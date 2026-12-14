#!/usr/bin/env bash
set -Eeuo pipefail

# Reproducible MapLibre Native Qt dependency build for OpenVFR.
# Default renderer is Vulkan; set OPENVFR_QT_RENDERER=opengl for fallback.
readonly MAPLIBRE_QT_REPO="https://github.com/maplibre/maplibre-native-qt.git"
readonly MAPLIBRE_QT_PIN="399311ee6389c32240cc8bcaae7ad751749de1bb"

fail() {
    printf 'ERROR: %s\n' "$*" >&2
    exit 1
}

for command_name in git cmake ninja; do
    command -v "$command_name" >/dev/null 2>&1 || fail "Missing required command: $command_name"
done

qt_qmake="${QT_QMAKE:-qmake6}"
command -v "$qt_qmake" >/dev/null 2>&1 || fail "Qt 6 qmake was not found. Install Qt 6.5+ development tools or set QT_QMAKE."

qt_version="$("$qt_qmake" -query QT_VERSION 2>/dev/null || true)"
[[ -n "$qt_version" ]] || fail "Could not query the Qt version using $qt_qmake."
dpkg --compare-versions "$qt_version" ge "6.5" || fail "MapLibre Native Qt requires Qt 6.5 or newer; found $qt_version."

cmake_version="$(cmake --version | awk 'NR == 1 {print $3}')"
dpkg --compare-versions "$cmake_version" ge "3.25" || fail "The pinned MapLibre Native core requires CMake 3.25 or newer; found $cmake_version."

renderer="${OPENVFR_QT_RENDERER:-vulkan}"
case "$renderer" in
    vulkan)
        renderer_options=(-DMLN_WITH_VULKAN=ON -DMLN_WITH_OPENGL=OFF -DMLN_WITH_METAL=OFF)
        ;;
    opengl)
        renderer_options=(-DMLN_WITH_VULKAN=OFF -DMLN_WITH_OPENGL=ON -DMLN_WITH_METAL=OFF)
        ;;
    *)
        fail "OPENVFR_QT_RENDERER must be 'vulkan' or 'opengl', not '$renderer'."
        ;;
esac

deps_root="${OPENVFR_QT_DEPS_DIR:-$HOME/builds/openvfr-deps}"
source_dir="$deps_root/maplibre-native-qt"
build_dir="$source_dir/build/openvfr-$renderer"
prefix="${QMAPLIBRE_PREFIX:-$HOME/.local/opt/qmaplibre-native-qt-$renderer}"
qt_root="${QT_ROOT_DIR:-$("$qt_qmake" -query QT_INSTALL_PREFIX)}"

mkdir -p "$deps_root"

if [[ ! -d "$source_dir/.git" ]]; then
    if [[ -e "$source_dir" ]]; then
        fail "$source_dir exists but is not a Git checkout; move it aside rather than overwriting it."
    fi
    git clone "$MAPLIBRE_QT_REPO" "$source_dir"
fi

origin="$(git -C "$source_dir" remote get-url origin)"
[[ "$origin" == "$MAPLIBRE_QT_REPO" || "$origin" == "git@github.com:maplibre/maplibre-native-qt.git" ]] || \
    fail "Unexpected origin in $source_dir: $origin"

git -C "$source_dir" fetch origin "$MAPLIBRE_QT_PIN"
git -C "$source_dir" checkout --detach "$MAPLIBRE_QT_PIN"
git -C "$source_dir" submodule update --init --recursive

toolchain_file=""
multiarch="$(dpkg-architecture -qDEB_HOST_MULTIARCH 2>/dev/null || true)"
if [[ -n "$multiarch" && -f "$qt_root/lib/$multiarch/cmake/Qt6/qt.toolchain.cmake" ]]; then
    toolchain_file="$qt_root/lib/$multiarch/cmake/Qt6/qt.toolchain.cmake"
elif [[ -f "$qt_root/lib/cmake/Qt6/qt.toolchain.cmake" ]]; then
    toolchain_file="$qt_root/lib/cmake/Qt6/qt.toolchain.cmake"
fi

cmake_args=(
    -S "$source_dir"
    -B "$build_dir"
    -G Ninja
    -DCMAKE_BUILD_TYPE=Release
    -DCMAKE_INSTALL_PREFIX="$prefix"
    -DCMAKE_PREFIX_PATH="$qt_root"
    -DQT_VERSION_MAJOR=6
    -DMLN_WITH_PMTILES=ON
    -DMLN_WITH_GLFW=OFF
    -DMLN_WITH_WERROR=OFF
    -DMLN_QT_WITH_INTERNAL_ICU=ON
    -DMLN_QT_WITH_QUICK_PLUGIN=ON
    -DMLN_QT_WITH_LOCATION=ON
    -DMLN_QT_WITH_WIDGETS=OFF
    "${renderer_options[@]}"
)
if [[ -n "$toolchain_file" ]]; then
    cmake_args+=(-DCMAKE_TOOLCHAIN_FILE="$toolchain_file")
fi

printf '\nBuilding MapLibre Native Qt at %s\n' "$MAPLIBRE_QT_PIN"
printf 'Qt: %s (%s)\nRenderer: %s\nInstall prefix: %s\n' "$qt_root" "$qt_version" "$renderer" "$prefix"

cmake "${cmake_args[@]}"
cmake --build "$build_dir" --parallel "${BUILD_JOBS:-2}"
cmake --install "$build_dir"

config_file="$(find "$prefix" -name QMapLibreConfig.cmake -print -quit)"
[[ -n "$config_file" ]] || fail "Install completed but QMapLibreConfig.cmake was not found under $prefix."

printf '\nMapLibre Native Qt installed.\n'
printf 'Use this prefix when configuring OpenVFR:\n'
printf '  export QMAPLIBRE_PREFIX=%q\n' "$prefix"
printf '  export QMapLibre_DIR=%q\n' "$(dirname "$config_file")"
