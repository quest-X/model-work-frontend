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
for model in \
    yolo26n-seg.onnx:711e0ef837c677ae4006f65fe503a62a6b0529979f4828ed50b674a7482b7d2e \
    yolo26n-sem.onnx:7b3881f57103a42a14c40737885346f3349fa0387c9a4ecaa3cc348b3c0c4e9d \
    yolo26n-cls.onnx:4592c7decf302241346fad321d7f155ff796bfc441086426848b0d7175bd20a1 \
    yolo26n-obb.onnx:02f7c539600296d7389341280beb82da810b15dc09c54cf2bc70f7f610331b38 \
    yolo26n-pose.onnx:93fc5e1d6b7690f33b4e1d60d6e9aec1cea14bdbc361bfae11778969be662078 \
    yolo26n-depth.onnx:6583ec12521a7e75eacb209db63393158c7e0e772cda9fdad8c8c0fe74af2a1e; do
    name=${model%%:*}
    digest=${model#*:}
    download "https://github.com/ultralytics/assets/releases/download/v8.4.0/$name" "$staging/$name"
    printf '%s  %s\n' "$digest" "$staging/$name" | shasum -a 256 -c
done
ort_archive="$staging/ort.tgz"
download https://registry.npmjs.org/onnxruntime-web/-/onnxruntime-web-1.30.0.tgz "$ort_archive"
verify_npm_archive "$ort_archive" 'q0y+JrrtukXSzsBWEMccVfqX25LRmosXHF+CaRJmg8pZClzcV7svNc4rKY3jL02Vb7QmRMDs1SigqR4CXAfKYQ=='
mkdir "$staging/ort"
# Match the CPU runtime selected by BrowserObjectDetector.
for file in ort.wasm.min.js ort-wasm-simd-threaded.{mjs,wasm}; do
    tar -xOf "$ort_archive" "package/dist/$file" > "$staging/ort/$file"
done

ocr_model_base=https://paddle-model-ecology.bj.bcebos.com/paddlex/official_inference_model/paddle3.0.0
ocr_det=PP-OCRv5_mobile_det_onnx_infer.tar
ocr_rec=PP-OCRv5_mobile_rec_onnx_infer.tar
ocr_det_sha=781056046c9ed77a15c94681605db6a0f62317c2e9cce6931c71da2478d4bc30
ocr_rec_sha=f7e792bc836f36e7ef895ad47c426d75b0b75b1650caa6d63fe9418441ffba8c
download "$ocr_model_base/$ocr_det" "$staging/$ocr_det"
download "$ocr_model_base/$ocr_rec" "$staging/$ocr_rec"
printf '%s  %s\n' "$ocr_det_sha" "$staging/$ocr_det" "$ocr_rec_sha" "$staging/$ocr_rec" | shasum -a 256 -c

cat > "$staging/NOTICE.txt" <<EOF
OpenSight browser inference

Ultralytics YOLO26n object detection weights, upstream assets release v8.4.0
Model: $model_url
SHA-256: $model_sha256
Source checkpoint: https://github.com/ultralytics/assets/releases/download/v8.4.0/yolo26n.pt
Export code: https://github.com/ultralytics/ultralytics/tree/v8.4.38
Assets source: https://github.com/ultralytics/assets/tree/v8.4.0
Task models: yolo26n-seg/sem/depth/cls/pose/obb.onnx from the same v8.4.0 release; verified by SHA-256 during staging.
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

Meta Segment Anything (SAM ViT-B) weights converted to ONNX by ONNX Community
Model: https://huggingface.co/onnx-community/sam-vit-base-ONNX/tree/0a968b695af3aa98829b5daadc574daf7231c778
The browser fetches the uint8 encoder and decoder from the pinned revision on first use.
Source: https://github.com/facebookresearch/segment-anything
License: Apache-2.0, https://github.com/facebookresearch/segment-anything/blob/main/LICENSE
Transformers.js 3.8.1: https://github.com/huggingface/transformers.js (Apache-2.0, see Transformers-js-Apache-2.0.txt)
SAM runtime: ONNX Runtime Web 1.22.0-dev.20250409-89f8206ba4 (MIT)
d3-contour 4.0.2: https://github.com/d3/d3-contour (ISC, see d3-contour-ISC.txt)

PaddleOCR.js 0.4.2 and PaddleOCR PP-OCRv5 Mobile models
Source: https://github.com/PaddlePaddle/PaddleOCR/tree/main/paddleocr-js
SDK: https://www.npmjs.com/package/@paddleocr/paddleocr-js/v/0.4.2
License: Apache-2.0, https://github.com/PaddlePaddle/PaddleOCR/blob/main/LICENSE
Detection: $ocr_model_base/$ocr_det (SHA-256 $ocr_det_sha)
Recognition: $ocr_model_base/$ocr_rec (SHA-256 $ocr_rec_sha)
OCR Worker runtime: ONNX Runtime Web 1.24.3 (MIT; see ONNX-Runtime-MIT.txt)
OpenCV.js: https://github.com/opencv/opencv (Apache-2.0)
Clipper: https://sourceforge.net/projects/polyclipping/ (Boost Software License 1.0)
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
install -m 0644 "$staging/"*.onnx "$staging/NOTICE.txt" "$staging/ONNX-Runtime-MIT.txt" "$output/models/"
install -m 0644 node_modules/@ultralytics/yolo/LICENSE "$output/models/Ultralytics-AGPL-3.0.txt"
install -m 0644 node_modules/@huggingface/transformers/LICENSE "$output/models/Transformers-js-Apache-2.0.txt"
install -m 0644 node_modules/d3-contour/LICENSE "$output/models/d3-contour-ISC.txt"
install -m 0644 "$staging/ort/"* "$output/models/ort/"
mkdir -p "$output/models/sam-ort"
# Transformers.js uses the JSEP build even when executing on the CPU.
install -m 0644 node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.jsep.{mjs,wasm} "$output/models/sam-ort/"

mkdir -p "$output/models/ocr" "$output/models/ocr-ort"
install -m 0644 "$staging/$ocr_det" "$staging/$ocr_rec" "$output/models/ocr/"
# Match the ONNX Runtime Web version embedded in the PaddleOCR worker.
ocr_ort=node_modules/@paddleocr/paddleocr-js/node_modules/onnxruntime-web/dist
install -m 0644 "$ocr_ort"/ort-wasm-simd-threaded.jsep.{mjs,wasm} "$output/models/ocr-ort/"
