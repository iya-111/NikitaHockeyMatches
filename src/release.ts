const appVersion = "__APP_VERSION__";
const versionPattern = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/;
const versionReplyTimeout = 3000;
const activationTimeout = 15000;

export function isNewerVersion(candidate: string, current: string): boolean {
  if (!versionPattern.test(candidate) || !versionPattern.test(current)) return false;

  const candidateParts = candidate.split(".").map(BigInt);
  const currentParts = current.split(".").map(BigInt);
  for (const [index, part] of candidateParts.entries()) {
    if (part !== currentParts[index]) return part > currentParts[index];
  }
  return false;
}

export function showRelease(): void {
  const label = document.querySelector<HTMLElement>("#app-version");
  if (label) {
    label.textContent = `Версия ${appVersion}`;
    label.hidden = false;
  }
}

function readWorkerVersion(worker: ServiceWorker): Promise<string | undefined> {
  const channel = new MessageChannel();
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(undefined), versionReplyTimeout);

    function finish(version: string | undefined): void {
      clearTimeout(timer);
      channel.port1.close();
      resolve(version);
    }

    channel.port1.onmessage = ({ data }) => finish(typeof data === "string" ? data : undefined);
    try {
      worker.postMessage("get-version", [channel.port2]);
    } catch {
      channel.port2.close();
      finish(undefined);
    }
  });
}

export function watchForUpdates(
  registration: ServiceWorkerRegistration,
  serviceWorkers: ServiceWorkerContainer,
): void {
  const button = document.querySelector<HTMLButtonElement>("#apply-update");
  const status = document.querySelector<HTMLElement>("#update-status");
  if (!button || !status) return;

  const updateButton = button;
  const updateStatus = status;
  let offeredWorker: ServiceWorker | undefined;
  let applying = false;
  let activationTimer: ReturnType<typeof setTimeout> | undefined;
  let currentController = serviceWorkers.controller;
  let checkInProgress = false;

  async function offerWaitingWorker(): Promise<void> {
    const waiting = registration.waiting;
    if (!waiting) {
      offeredWorker = undefined;
      updateButton.hidden = true;
      return;
    }

    const version = await readWorkerVersion(waiting);
    if (registration.waiting !== waiting) return;

    offeredWorker = version && isNewerVersion(version, appVersion) ? waiting : undefined;
    updateButton.hidden = !offeredWorker;
    if (offeredWorker) updateButton.textContent = `Обновить до ${version}`;
  }

  function observeInstallation(): void {
    const worker = registration.installing;
    worker?.addEventListener("statechange", () => void offerWaitingWorker());
  }

  async function checkForUpdates(): Promise<void> {
    if (checkInProgress) return;
    checkInProgress = true;
    try {
      await registration.update();
    } catch (error) {
      // Проверка может завершиться ошибкой без сети, пока сохранённая сборка продолжает работать.
      console.debug("Service Worker update check failed", error);
    } finally {
      checkInProgress = false;
      void offerWaitingWorker();
    }
  }

  function reportActivationFailure(): void {
    clearTimeout(activationTimer);
    applying = false;
    updateButton.disabled = false;
    updateStatus.textContent = "Не удалось применить обновление. Попробуйте ещё раз.";
    updateStatus.hidden = false;
    void offerWaitingWorker();
  }

  serviceWorkers.addEventListener("controllerchange", () => {
    const nextController = serviceWorkers.controller;
    if (nextController && nextController !== currentController && (currentController || applying)) {
      clearTimeout(activationTimer);
      window.location.reload();
    }
    currentController = nextController;
  });

  button.addEventListener("click", () => {
    if (applying || !offeredWorker || offeredWorker !== registration.waiting) return;
    applying = true;
    button.disabled = true;
    status.textContent = "Применяем обновление…";
    status.hidden = false;
    activationTimer = setTimeout(reportActivationFailure, activationTimeout);
    try {
      offeredWorker.postMessage("apply-update");
    } catch {
      reportActivationFailure();
    }
  });

  registration.addEventListener("updatefound", observeInstallation);
  observeInstallation();
  void offerWaitingWorker();
  void checkForUpdates();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") void checkForUpdates();
  });
  window.addEventListener("online", () => void checkForUpdates());
}
