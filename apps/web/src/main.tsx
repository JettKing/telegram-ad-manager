import React from "react";
import ReactDOM from "react-dom/client";
import "./styles/tokens.css";
import "./styles/reset.css";
import "./styles/global.css";
import "./shared/ui/components.css";
import App from "./App";
import "./styles/glass-overrides.css";
import { initializeTelegramWebApp } from "./telegram";
import { AppRouterProvider } from "./app/providers/AppRouterProvider";

initializeTelegramWebApp();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <AppRouterProvider>
      <App />
    </AppRouterProvider>
  </React.StrictMode>,
);
