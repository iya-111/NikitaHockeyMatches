interface SQLiteDatabase {
  run(sql: string): void;
  export(): Uint8Array;
  close(): void;
}

declare function initSqlJs(options: {
  locateFile: (filename: string) => string;
}): Promise<{
  Database: new (data?: Uint8Array) => SQLiteDatabase;
}>;
