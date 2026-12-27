import type { Report } from "./probe.worker";

declare global {
  interface Window {
    probeReport?: Report;
    __TAURI__?: {
      core: { invoke(command: string, args: object): Promise<void> };
    };
  }
}

function finish(report: Report) {
  const text = [navigator.userAgent, ...report.lines].join("\n");
  const element = document.getElementById("report");
  if (element) element.textContent = text;
  window.probeReport = report;
  window.__TAURI__?.core.invoke("finish", { passed: report.passed, text });
}

const worker = new Worker(new URL("./probe.worker.ts", import.meta.url), {
  type: "module",
});
worker.onmessage = ({ data }: MessageEvent<Report>) => finish(data);
worker.onerror = (event) =>
  finish({ passed: false, lines: [`FAIL worker: ${event.message}`] });
