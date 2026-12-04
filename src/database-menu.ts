import { exportDatabase, importDatabase } from "./database.js";

export function mountDatabaseMenu(): void {
  const exportButton = document.querySelector<HTMLButtonElement>("#export-database")!;
  const importButton = document.querySelector<HTMLButtonElement>("#import-database")!;
  const input = document.querySelector<HTMLInputElement>("#database-file")!;
  const status = document.querySelector<HTMLElement>("#database-status")!;

  function report(message: string): void {
    status.textContent = message;
    status.hidden = !message;
  }

  async function run(operation: () => Promise<void>): Promise<void> {
    exportButton.disabled = importButton.disabled = true;
    report("");
    try {
      await operation();
    } finally {
      exportButton.disabled = importButton.disabled = false;
    }
  }

  exportButton.onclick = () => void run(async () => {
    try {
      const bytes = await exportDatabase();
      const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: "application/vnd.sqlite3" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "nikita-hockey-matches.sqlite";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
      report("Файл базы подготовлен к скачиванию.");
    } catch (error) {
      console.error(error);
      report("Не удалось экспортировать базу.");
    }
  });

  importButton.onclick = () => input.click();
  input.onchange = () => {
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    void run(async () => {
      try {
        const replaced = await importDatabase(new Uint8Array(await file.arrayBuffer()), () =>
          window.confirm("Заменить всю локальную базу выбранной копией? Текущие результаты будут удалены."));
        if (replaced) window.location.reload();
        else report("Импорт отменён.");
      } catch (error) {
        console.error(error);
        const message = error instanceof Error && error.message.startsWith("Для импорта")
          ? error.message : "Импорт не удался. Проверьте, что выбрана резервная копия приложения.";
        report(message);
      }
    });
  };
}
