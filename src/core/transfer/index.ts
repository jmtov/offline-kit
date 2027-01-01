/** Datos que se descargan, se editan a mano y se vuelven a subir: CSV dentro de un `.zip`. */
export { type Cell, decodeCsv, parseCsv, toCsv } from './csv';
export { crc32, unzip, zip } from './zip';
