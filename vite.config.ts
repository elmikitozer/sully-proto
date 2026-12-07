import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
// map.json (drawn map + walkway network) is ~330 kB on its own, hence the higher limit.
export default defineConfig({ plugins: [react()], build: { chunkSizeWarningLimit: 1200 } })
