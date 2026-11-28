import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Tailwind v4 runs as a Vite plugin. The theme (colors, fonts, dark mode)
// lives in src/styles/index.css instead of a tailwind.config.js file.
export default defineConfig({
  plugins: [react(), tailwindcss()],
});
