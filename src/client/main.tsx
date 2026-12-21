import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { applyTheme, getInitialTheme } from "./lib/theme";

// Apply the persisted theme before React renders — no inline <script>, CSP-safe.
applyTheme(getInitialTheme());

import "./styles/index.css";

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("Missing #root element");

createRoot(rootEl).render(
	<StrictMode>
		<App />
	</StrictMode>,
);
