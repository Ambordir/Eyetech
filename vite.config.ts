import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  const apiPort = env.EYETECH_API_PORT || '3001';

  const apiProxy = {
    '/api': {
      target: `http://127.0.0.1:${apiPort}`,
      changeOrigin: true,
    },
  };

  return {
    base: env.VITE_BASE_PATH || '/',
    plugins: [react(), tailwindcss()],
    server: {
      port: 5173,
      host: true,
      proxy: apiProxy,
    },
    preview: {
      port: 4173,
      host: true,
      proxy: apiProxy,
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('@mediapipe/tasks-vision')) return 'mediapipe-vision';
              if (id.includes('html2canvas')) return 'pdf-html2canvas';
              if (id.includes('jspdf') || id.includes('dompurify')) {
                return 'pdf-export';
              }
              if (id.includes('recharts') || id.includes('d3-')) return 'charts-recharts';
              if (id.includes('lucide-react')) return 'ui-icons';
              if (id.includes('react')) return 'react-core';
            }
            return undefined;
          },
        },
      },
    },
  };
});
