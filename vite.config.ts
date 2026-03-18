import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { crx } from '@crxjs/vite-plugin';
import manifest from './manifest.json';
import path from 'path';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    crx({ manifest }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: process.env.NODE_ENV === 'development',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('@langchain/openai')) {
            return 'langchain-openai';
          }

          if (id.includes('@langchain/google-genai')) {
            return 'langchain-google';
          }

          if (
            id.includes('@langchain/core/prompts')
            || id.includes('@langchain/core/output_parsers')
          ) {
            return 'langchain-prompting';
          }

          if (id.includes('@langchain/core')) {
            return 'langchain-core';
          }

          if (id.includes('@google/genai')) {
            return 'google-sdk';
          }
        },
      },
    },
  },
});
