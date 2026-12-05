#!/bin/sh
# Xcode pre-build step: compiles the iPerf3 sources shared with Android (libs/iperf/src) into a static library for
# the current SDK and architectures. The sources are copied to the build folder so iperf_config_ios.h can stand in
# for the Linux iperf_config.h there; nothing in libs/ is modified.
set -eu
SRC="${SRCROOT}/../libs/iperf/src"
HERE="${SRCROOT}/iperf"
WORK="${DERIVED_FILE_DIR}/iperf-build"
OUT="${DERIVED_FILE_DIR}/libwfiperf.a"
rm -rf "$WORK"
mkdir -p "$WORK/src"
cp "$SRC"/*.c "$SRC"/*.h "$WORK/src/"
cp "$HERE/iperf_config_ios.h" "$WORK/src/iperf_config.h"
MODULES="cjson dscp iperf_api iperf_auth iperf_client_api iperf_error iperf_locale iperf_pthread iperf_sctp iperf_server_api iperf_tcp iperf_time iperf_udp iperf_util net tcp_info timer units"
case "$PLATFORM_NAME" in
  iphonesimulator) SUFFIX="-simulator" ;;
  *) SUFFIX="" ;;
esac
CC="$(xcrun -sdk "$PLATFORM_NAME" -f clang)"
LIBS=""
FAILED=""
for ARCH in $ARCHS; do
  OBJ="$WORK/obj-$ARCH"
  mkdir -p "$OBJ"
  FLAGS="-target ${ARCH}-apple-ios${IPHONEOS_DEPLOYMENT_TARGET}${SUFFIX} -isysroot ${SDKROOT} -O2 -fPIC -w"
  for m in $MODULES; do
    "$CC" $FLAGS -I"$WORK/src" -Dsocket=wf_socket -Dclose=wf_close -Dwrite=wf_write -c "$WORK/src/$m.c" -o "$OBJ/$m.o" || FAILED="$FAILED $m"
  done
  # Report every module that fails in one build, not only the first.
  if [ -n "$FAILED" ]; then echo "error: iPerf3 modules failed to compile:$FAILED" >&2; exit 1; fi
  "$CC" $FLAGS -I"$WORK/src" -I"$HERE" -c "$HERE/wf_iperf_ios.c" -o "$OBJ/wf_iperf_ios.o"
  xcrun libtool -static -o "$OBJ/libwfiperf.a" "$OBJ"/*.o
  LIBS="$LIBS $OBJ/libwfiperf.a"
done
xcrun lipo -create $LIBS -output "$OUT"
echo "iPerf3 static library: $OUT"
