/** Exportar e importar un archivo de respaldo de las colecciones de `sync`. */
export {
  applyBackup,
  type BackupFile,
  buildBackup,
  type ImportError,
  type ImportErrorCode,
  type ImportPreview,
  type ImportSpec,
  type InvalidRecord,
  type ParsedBackup,
  type ParseResult,
  parseBackup,
  previewBackup,
  serializeBackup,
} from './backup';
export { createBackupLog, daysSince } from './backupLog';
export { type SaveEnvironment, type SaveResult, saveFile } from './saveFile';
