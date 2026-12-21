import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	root: "src/client",
	plugins: [react(), tailwindcss()],
	build: {
		outDir: "../../dist/client",
		emptyOutDir: true,
		// Never inline font files as `data:` URIs in the CSS bundle: the strict
		// HTML CSP only allows `font-src 'self'`, so tiny subset fonts must be
		// emitted as hashed asset files instead.
		assetsInlineLimit: (filePath: string) => (filePath.endsWith(".woff2") ? false : undefined),
	},
	server: {
		port: 5173,
		proxy: {
			"/api": "http://localhost:8787",
		},
	},
});
