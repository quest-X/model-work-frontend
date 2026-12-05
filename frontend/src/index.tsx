import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.scss';
import App from './App';
import configureStore from './configureStore';
import {rootReducer} from './store';
import { Provider } from 'react-redux';
import { AppInitializer } from './logic/initializer/AppInitializer';
import { registerEngineStore } from './utils/DefaultBackendUrl';
import {DemoBanner} from './demo/DemoBanner';
import {isDemoMode, isDemoWorkerControlling, leaveDemoMode, prepareDemoMode} from './demo/DemoMode';

// Store imports can bring this entry through HMR again; keep one owner of the DOM and state.
// Divide hot through a binding: Vite replaces `import.meta.hot` with a boolean in
// production builds, and `false?.data.runtime` would dereference `.runtime` on undefined.
const hot = import.meta.hot;
const runtime: {root: ReactDOM.Root; store: ReturnType<typeof configureStore>; initialized: boolean} =
    (hot ? hot.data.runtime : undefined) ?? {
        root: ReactDOM.createRoot(document.getElementById('root') || document.createElement('div')),
        store: configureStore(),
        initialized: false,
    };
const {root} = runtime;
export const store = runtime.store;
if (import.meta.hot) {
    import.meta.hot.data.runtime = runtime;
    store.replaceReducer(rootReducer);
    import.meta.hot.accept();
}
registerEngineStore(store);

const renderApp = () => {
    // shortcut: bootstrap JSX changes need a reload; normal components use Fast Refresh.
    if (runtime.initialized) return;
    AppInitializer.inti();
    runtime.initialized = true;
    root.render(
        <React.StrictMode>
            <Provider store={store}>
                <DemoBanner/>
                <App />
            </Provider>
        </React.StrictMode>
    );
};

if (!runtime.initialized && (isDemoMode || isDemoWorkerControlling())) {
    root.render(<main className='DemoBootstrap'>{isDemoMode ? '正在准备示例数据…' : '正在切换到标注工作台…'}</main>);
    const prepare = isDemoMode ? prepareDemoMode : leaveDemoMode;
    prepare().then(ready => {
        if (ready) renderApp();
    }).catch(cause => root.render(<main className='DemoBootstrap error'>
        {cause instanceof Error ? cause.message : '工作台初始化失败'}
    </main>));
} else {
    renderApp();
}
