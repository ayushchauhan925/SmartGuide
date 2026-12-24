import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import basicSsl from "@vitejs/plugin-basic-ssl";
import net from "node:net";
import path from "node:path";

const PORT = 5173;
const HTTPS_INTERNAL_PORT = 5174;

/**
 * In HTTPS mode Vite listens on an internal port, and this front door on 5173 sniffs each
 * connection: TLS traffic is piped through, plain `http://` requests (old bookmarks, autocomplete,
 * old QR codes) get a redirect to the https:// address instead of an empty response.
 */
function httpToHttpsRedirect(): Plugin {
  return {
    name: "smartguide-http-to-https",
    apply: "serve",
    configureServer() {
      const door = net.createServer((client) => {
        client.once("data", (first) => {
          if (first[0] === 0x16) {
            // TLS handshake: hand the connection to Vite
            const upstream = net.connect(HTTPS_INTERNAL_PORT, "127.0.0.1", () => {
              upstream.write(first);
              client.pipe(upstream).pipe(client);
            });
            upstream.on("error", () => client.destroy());
          } else {
            const head = first.toString("latin1");
            const target = /^[A-Z]+ (\S+)/.exec(head)?.[1] ?? "/";
            const host = (/^host:\s*([^\s:]+)/im.exec(head)?.[1] ?? "localhost") + `:${PORT}`;
            client.end(
              `HTTP/1.1 301 Moved Permanently\r\nLocation: https://${host}${target}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`
            );
          }
        });
        client.on("error", () => client.destroy());
      });
      door.listen(PORT, "0.0.0.0");
    },
  };
}

// `npm run dev:https` serves over HTTPS with a self-signed certificate. Phones only allow
// live camera access (the in-app QR scanner) on secure pages, so use it for phone demos.
export default defineConfig(({ mode }) => {
  const https = mode === "https";
  return {
    plugins: [react(), tailwindcss(), ...(https ? [basicSsl(), httpToHttpsRedirect()] : [])],
    resolve: {
      alias: { "@": path.resolve(__dirname, "src") },
    },
    server: {
      port: https ? HTTPS_INTERNAL_PORT : PORT,
      strictPort: true,
      host: true, // reachable from phones on the same Wi-Fi (for QR scanning demos)
      hmr: https ? { clientPort: PORT } : undefined,
      // The Express API runs separately; Vite forwards /api to it so cookies stay same-origin.
      proxy: {
        "/api": { target: "http://localhost:4000", changeOrigin: false },
      },
    },
    preview: {
      port: PORT,
      proxy: {
        "/api": { target: "http://localhost:4000", changeOrigin: false },
      },
    },
  };
});
