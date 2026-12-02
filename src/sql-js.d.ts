interface SQLiteDatabase {
  run(sql: string, parameters?: readonly string[]): void;
  exec(sql: string, parameters?: readonly string[]): { values: (string | number | null)[][] }[];
  export(): Uint8Array;
  close(): void;
}

declare function initSqlJs(options: {
  locateFile: (filename: string) => string;
}): Promise<{
  Database: new (data?: Uint8Array) => SQLiteDatabase;
}>;
