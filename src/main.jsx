import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import ThemeProvider from "@/components/ThemeProvider";
import { LanguageProvider } from "@/context/LanguageContext";
import { AuthProvider } from "@/context/AuthContext";
import App from "@/App.jsx";
import ErrorBoundary from "@/components/ErrorBoundary";
import "@/index.css";

// Keep the site out of search engines (set VITE_NOINDEX=true on the host, plus
// SITE_NOINDEX=true for /robots.txt and /sitemap.xml) - e.g. while the project is
// being assessed and you don't want it crawled.
if (import.meta.env.VITE_NOINDEX === 'true') {
  const robots = document.createElement('meta');
  robots.name = 'robots';
  robots.content = 'noindex, nofollow';
  document.head.appendChild(robots);
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ThemeProvider defaultTheme="default">
      <LanguageProvider>
        <AuthProvider>
          <ErrorBoundary>
            <App />
          </ErrorBoundary>
        </AuthProvider>
      </LanguageProvider>
    </ThemeProvider>
  </StrictMode>,
);
