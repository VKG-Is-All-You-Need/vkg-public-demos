/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_RUNTIME_MODE?: 'browser' | 'http';
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
