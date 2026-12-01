import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Keep the accepted design JSON as the single source; only prefixed variables
// are emitted so later-stage legacy pages keep their current styles.
function studioTokens() {
  const publicId = 'virtual:studio-v12-tokens.css', id = '\0studio-v12-tokens.css';
  const file = fileURLToPath(new URL('../../design/tokens.json', import.meta.url));
  return {
    name: 'studio-v12-tokens',
    resolveId(source) { if (source === publicId) return id; },
    load(source) {
      if (source !== id) return;
      this.addWatchFile(file);
      const tokens = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
      const values = { ...tokens.colors, ...Object.fromEntries(Object.entries(tokens.numbers).map(([key, value]) => [key, `${value}px`])) };
      for (const [name, opacity] of Object.entries(tokens.glass)) if (typeof opacity === 'number' && opacity <= 1) values[`glass-${name}`] = `rgba(255,255,255,${opacity})`;
      return `:root{${Object.entries(values).map(([key, value]) => `--v12-${key}:${value};`).join('')}}`;
    },
  };
}
export default defineConfig({ plugins: [vue(), studioTokens()], base: './' });
