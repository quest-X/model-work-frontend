import type * as OnnxRuntime from 'onnxruntime-web';

export async function loadBrowserOrt(provider: 'wasm' | 'webgpu' = 'wasm'): Promise<typeof OnnxRuntime> {
    const base = new URL('/models/ort/', self.location.origin);
    const runtimeUrl = new URL(`ort.${provider}.min.mjs`, base).href;
    const runtime: typeof OnnxRuntime = await import(/* @vite-ignore */ runtimeUrl);
    runtime.env.wasm.wasmPaths = base.href;
    runtime.env.wasm.numThreads = 1;
    return runtime;
}

// The pinned Ultralytics WASM bindings look up ORT on the global object.
export async function initRuntime(features: number): Promise<boolean> {
    if (features !== 0) throw new Error('Browser YOLO uses the CPU runtime');
    const scope = globalThis as typeof globalThis & {ort?: typeof OnnxRuntime};
    if (scope.ort) return false;
    scope.ort = await loadBrowserOrt();
    return true;
}

// The SDK's Beacon API is unavailable inside a Worker.
export const trackSessionInit = (): boolean => false;
