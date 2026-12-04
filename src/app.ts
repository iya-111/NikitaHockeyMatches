import { mountDatabaseMenu } from "./database-menu.js";
import { initializeDatabase } from "./database.js";
import { showRelease, watchForUpdates } from "./release.js";
import { mountTournaments } from "./tournaments/view.js";

showRelease();
mountDatabaseMenu();
mountTournaments(document.querySelector<HTMLElement>("#tournaments")!);

function reportStartupError(message: string, error: unknown): void {
  console.error(error);
  const status = document.querySelector<HTMLElement>("#startup-error");
  if (status) {
    status.textContent = [status.textContent, message].filter(Boolean).join(" ");
    status.hidden = false;
  }
}

async function prepareOfflineMode(): Promise<void> {
  const registration = await navigator.serviceWorker.register("./service-worker.js");
  watchForUpdates(registration, navigator.serviceWorker);
  if (registration.active?.state === "activated") return;

  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker) throw new Error("Service Worker is missing after registration");

  await new Promise<void>((resolve, reject) => {
    function checkState(): void {
      if (worker?.state === "activated") {
        worker.removeEventListener("statechange", checkState);
        resolve();
      } else if (worker?.state === "redundant") {
        worker.removeEventListener("statechange", checkState);
        reject(new Error("Service Worker installation failed"));
      }
    }

    worker.addEventListener("statechange", checkState);
    checkState();
  });
}

void prepareOfflineMode()
  .catch((error: unknown) => {
    reportStartupError("Не удалось включить офлайн-режим.", error);
  })
  .finally(() => document.querySelector("#offline-progress")?.remove());

void initializeDatabase().catch((error: unknown) => {
  reportStartupError("Не удалось открыть локальную базу данных.", error);
});
