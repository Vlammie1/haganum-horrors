// Welke Chrome de testtools gebruiken. Standaard de losse "headless shell" van Playwright
// (%LOCALAPPDATA%/ms-playwright): een gewone chrome.exe wordt op sommige pc's door een
// blokkeerprogramma afgesloten zonder melding. CHROME=<pad> kiest zelf.
import fs from "node:fs";
import path from "node:path";

export function chromePath() {
  if (process.env.CHROME) return process.env.CHROME;
  // Linux (bijvoorbeeld een testserver met Playwright)
  for (const exe of ["/opt/pw-browsers/chromium", "/usr/bin/google-chrome", "/usr/bin/chromium"]) if (process.platform === "linux" && fs.existsSync(exe)) return exe;
  const root = path.join(process.env.LOCALAPPDATA || "", "ms-playwright");
  if (fs.existsSync(root)) {
    const dirs = fs.readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse();
    for (const d of dirs) {
      const exe = path.join(root, d, "chrome-headless-shell-win64", "chrome-headless-shell.exe");
      if (fs.existsSync(exe)) return exe;
    }
  }
  return "C:/Program Files/Google/Chrome/Application/chrome.exe";
}
