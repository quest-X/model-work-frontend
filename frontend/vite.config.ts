import {
  defineConfig,
  loadEnv,
  Plugin,
  UserConfig,
  UserConfigExport,
} from 'vite';
import {execFileSync} from 'child_process';
import {resolve} from 'path';

import react from '@vitejs/plugin-react';

const readGit = (...args: string[]): string => {
  try {
    return execFileSync('git', args, {
      cwd: process.cwd(),
      encoding: 'utf8',
    }).trim();
  } catch {
    return '';
  }
};

const devRevisionPlugin: Plugin = {
  name: 'opensight-dev-revision',
  configureServer(server) {
    server.middlewares.use('/__opensight_dev.json', (_request, response) => {
      const upstream = readGit(
        'rev-parse',
        '--abbrev-ref',
        '--symbolic-full-name',
        '@{upstream}',
      );
      const [behind = '0', ahead = '0'] = upstream
        ? readGit('rev-list', '--left-right', '--count', `${upstream}...HEAD`).split(/\s+/)
        : [];
      response.setHeader('Content-Type', 'application/json; charset=utf-8');
      response.end(JSON.stringify({
        branch: readGit('branch', '--show-current') || 'detached',
        commit: readGit('rev-parse', '--short=12', 'HEAD') || 'unknown',
        dirty: Boolean(readGit('status', '--porcelain')),
        upstream: upstream || null,
        ahead: Number(ahead),
        behind: Number(behind),
      }, null, 2));
    });
  },
};

export default ({ mode }: UserConfig): UserConfigExport => {
  const appMode = mode || 'development';
  const env = loadEnv(appMode, process.cwd());
  // Pages opts in through its build process. An old local .env must not enable the demo.
  delete env.VITE_OPENSIGHT_DEMO;
  process.env = { ...process.env, ...env };
  const privateProxyEnv = loadEnv(appMode, process.cwd(), 'LLM_CONTROL_PROXY_');
  // Browser OCR's runtime uses BigInt syntax, so the app requires a modern browser.
  const browserTarget = 'es2022';
  const base = '/';
  const backendTarget = process.env.VITE_OPENSIGHT_BACKEND_TARGET
    || 'https://127.0.0.1:58600';
  const serviceProxy = {
    target: backendTarget,
    changeOrigin: true,
    secure: false,
  };
  const llmControlAuthToken = process.env.LLM_CONTROL_PROXY_AUTH_TOKEN
    || privateProxyEnv.LLM_CONTROL_PROXY_AUTH_TOKEN;
  // ponytail: local dev proxy only; production should use a server-issued session.
  const llmControlProxy = llmControlAuthToken ? {
    ...serviceProxy,
    headers: { Authorization: `Bearer ${llmControlAuthToken}` },
  } : serviceProxy;
  return defineConfig({
    base,
    // Worktrees share node_modules, but must not overwrite each other's optimized deps.
    cacheDir: '.vite',
    // PaddleOCR locates its module worker relative to its own entry module.
    // Pre-bundling moves that entry into .vite/deps without copying the worker asset.
    optimizeDeps: {
      exclude: ['@paddleocr/paddleocr-js', '@ultralytics/yolo'],
      // The unbundled PaddleOCR entry imports these CommonJS packages as defaults.
      include: ['@paddleocr/paddleocr-js > clipper-lib', '@paddleocr/paddleocr-js > @techstark/opencv-js'],
      esbuildOptions: {target: browserTarget},
    },
    resolve: {
      alias: [{
        // Ultralytics 0.0.63 ships a document-based loader and a Beacon hook.
        find: /^\.\/snippets\/ort-web-d8e9a032d14319ec\/_(loader|telemetry)\.js$/,
        replacement: resolve(__dirname, 'src/demo/BrowserYoloOrt.ts'),
      }],
    },
    plugins: [react(), devRevisionPlugin],
    worker: {format: 'es'},
    define: {
      __OPENSIGHT_HOST_SYSTEM__: JSON.stringify(
        process.env.VITE_OPENSIGHT_HOST_SYSTEM || '',
      ),
      __OPENSIGHT_LOCAL_TAILCAT_NODE__: JSON.stringify(process.env.VITE_OPENSIGHT_LOCAL_TAILCAT_NODE || ''),
      __OPENSIGHT_DEMO__: JSON.stringify(process.env.VITE_OPENSIGHT_DEMO === '1'),
    },
    server: {
      port: Number(process.env.VITE_DEV_PORT || 3001),
      strictPort: true,
      proxy: {
        '/extension_service/extensions/llm-control': llmControlProxy,
        '/core_service': serviceProxy,
        '/extension_service': serviceProxy,
      },
    },
    preview: {
      proxy: {
        '/extension_service/extensions/llm-control': llmControlProxy,
        '/core_service': serviceProxy,
        '/extension_service': serviceProxy,
      },
    },
    build: {
      target: browserTarget,
      minify: 'terser',
      sourcemap: mode === 'development',
      chunkSizeWarningLimit: 1024 * 1024,
      rollupOptions: {
        treeshake: true,
        maxParallelFileReads: 4,
        output: {
          manualChunks: {
            lodash: ['lodash'],
            classnames: ['classnames'],
            runtime: ['react'],
            'runtime-dom': ['react-dom'],
            ui: ['@mui/material', '@mui/system'],
          },
        },
      },
    },
    esbuild: {
      logOverride: { 'this-is-undefined-in-esm': 'silent' }
    },
    css: {
      preprocessorOptions: {
        scss: {
          silenceDeprecations: ['legacy-js-api', 'import', 'global-builtin'],
        },
      },
      modules: {
        generateScopedName: mode === 'development' ? '[name]__[local]___[hash:base64:5]' : '[hash:base64:8]',
        scopeBehaviour: 'local',
        localsConvention: 'camelCase',
      },
      postcss: {
        plugins: [
          {
            postcssPlugin: 'internal:charset-removal',
            AtRule: {
              charset: (atRule) => {
                if (atRule.name === 'charset') {
                  atRule.remove();
                }
              },
            },
          },
        ],
      },
    },
  });
};
