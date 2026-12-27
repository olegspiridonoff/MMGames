import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'path';
import fs from 'fs';

function deployBundlePlugin(): Plugin {
  const rootDir = __dirname;
  const distDir = path.resolve(rootDir, 'dist');

  const copyFilteredDir = (src: string, dest: string, ignoreNames: string[]) => {
    if (!fs.existsSync(src)) return;
    fs.mkdirSync(dest, { recursive: true });

    for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
      if (ignoreNames.includes(entry.name) || entry.name.endsWith('.log')) {
        continue;
      }
      const srcPath = path.join(src, entry.name);
      const destPath = path.join(dest, entry.name);

      if (entry.isDirectory()) {
        copyFilteredDir(srcPath, destPath, ignoreNames);
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
    }
  };

  return {
    name: 'deploy-bundle-plugin',
    buildStart() {
      if (fs.existsSync(distDir)) {
        fs.rmSync(distDir, { recursive: true, force: true });
      }
    },
    closeBundle() {
      copyFilteredDir(
        path.resolve(rootDir, 'public/api'),
        path.resolve(distDir, 'public/api'),
        ['web.config']
      );

      copyFilteredDir(
        path.resolve(rootDir, 'workers'),
        path.resolve(distDir, 'workers'),
        ['models_cache', '__pycache__']
      );
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), deployBundlePlugin()],
  publicDir: false,

  build: {
    outDir: 'dist/public',
    emptyOutDir: true,
    rolldownOptions: {
      input: 'index.html',
      output: {
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/[name]-[hash].[ext]',
        codeSplitting: {
          groups: [
            {
              name: 'vendor',
              test: /node_modules/,
            },
          ],
        },
      },
    },
  },


  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost',
        changeOrigin: true
      },
      '/uploads': {
        target: 'http://localhost',
        changeOrigin: true
      }
    }
  },

  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@shared': path.resolve(__dirname, './src/shared'),
      '@admin': path.resolve(__dirname, './src/admin'),
      '@game': path.resolve(__dirname, './src/game')
    }
  }
});
