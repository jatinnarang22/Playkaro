import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API = 'http://localhost:3000';

// In dev, the React app runs on :5173 and everything else goes to the Node server on :3000.
// `host: true` lets a phone on the same Wi-Fi open the dev server too.
// `xfwd` passes the real browser address on, so the server can tell the phone from the laptop.
export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: API, xfwd: true },
      '/media': { target: API, xfwd: true },
      '/socket.io': { target: API, ws: true, xfwd: true },
    },
  },
});
