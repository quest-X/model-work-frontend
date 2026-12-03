#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 1 || -z ${1:-} || $1 == /* || $1 == -* ]]; then
    echo "Usage: $0 <relative build output directory>" >&2
    exit 2
fi

workspace=$(pwd -P)
output=$(cd -- "$1" && pwd -P)
if [[ $output != "$workspace/"* || -L "$output/models" || -L "$output/models/ort" ]]; then
    echo "Build output must be inside the current directory and use real model directories." >&2
    exit 2
fi

staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT

download() {
    curl --fail --silent --show-error --location --retry 3 --connect-timeout 15 --max-time 180 \
        "$1" --output "$2"
}

verify_npm_archive() {
    local digest
    digest=$(openssl dgst -sha512 -binary "$1" | openssl base64 -A)
    if [[ $digest != "$2" ]]; then
        echo "SHA-512 mismatch for $1" >&2
        exit 1
    fi
}

model_url=https://github.com/ultralytics/assets/releases/download/v8.4.0/yolo26n.onnx
model_sha256=2e947b787d9e787b93a16772a5f55b1d4d8c4d86f53146149c5d6a642442d6f7
download "$model_url" "$staging/yolo26n.onnx"
printf '%s  %s\n' "$model_sha256" "$staging/yolo26n.onnx" | shasum -a 256 -c

ort_archive="$staging/ort.tgz"
download https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.30.0.tgz "$ort_archive"
verify_npm_archive "$ort_archive" 'q0y+JrrtukXSzsBWEMccVfqX25LRmosXHF+CaRJmg8pZClzcV7svNc4rKY3jL02Vb7QmRMDs1SigqR4CXAfKYQ=='
mkdir "$staging/ort"
# These are the CPU and WebGPU files loaded by ort-web in @ultralytics/yolo 0.0.63.
for file in ort.wasm.min.js ort.webgpu.min.js \
    ort-wasm-simd-threaded.{mjs,wasm} ort-wasm-simd-threaded.jsep.{mjs,wasm}; do
    tar -xOf "$ort_archive" "package/dist/$file" > "$staging/ort/$file"
done

cat > "$staging/NOTICE.txt" <<EOF
OpenSight browser inference

Ultralytics YOLO26n object detection weights, upstream assets release v8.4.0
Model: $model_url
SHA-256: $model_sha256
Source checkpoint: https://github.com/ultralytics/assets/releases/download/v8.4.0/yolo26n.pt
Export code: https://github.com/ultralytics/ultralytics/tree/v8.4.38
Assets source: https://github.com/ultralytics/assets/tree/v8.4.0
License: AGPL-3.0, see Ultralytics-AGPL-3.0.txt
License information: https://www.ultralytics.com/license

Ultralytics browser inference 0.0.63
Source: https://github.com/ultralytics/inference/tree/c7a579755dc450735bb1da2c2bdd4edb0e7281bc
Package: https://www.npmjs.com/package/@ultralytics/yolo/v/0.0.63
License: AGPL-3.0, see Ultralytics-AGPL-3.0.txt

ONNX Runtime Web 1.30.0
Source: https://github.com/microsoft/onnxruntime
Package: https://www.npmjs.com/package/onnxruntime-web/v/1.30.0
License: MIT, see ONNX-Runtime-MIT.txt
Third-party notices: https://github.com/microsoft/onnxruntime/blob/main/ThirdPartyNotices.txt
EOF

cat > "$staging/ONNX-Runtime-MIT.txt" <<'EOF'
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
EOF

mkdir -p "$output/models/ort"
install -m 0644 "$staging/yolo26n.onnx" "$staging/NOTICE.txt" "$staging/ONNX-Runtime-MIT.txt" "$output/models/"
install -m 0644 node_modules/@ultralytics/yolo/LICENSE "$output/models/Ultralytics-AGPL-3.0.txt"
install -m 0644 "$staging/ort/"* "$output/models/ort/"
