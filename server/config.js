import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Demo kendi klasöründe ve portunda çalışır; gerçek toplantı kayıtlarına hiç dokunmaz. */
export const DEMO = process.argv.includes('--demo');
/**
 * Gerçek kayıtlar proje klasörüne değil, OneDrive'ın eşitlemediği %LOCALAPPDATA%\PARSMeeting altına yazılır.
 * PARS_DATA bunu açıkça değiştirir; boş değer yok sayılır (yoksa çalışma klasörüne düşerdi). Demo PARS_DATA'ya bakmaz.
 */
const local = path.join(process.env.LOCALAPPDATA?.trim() || path.join(os.homedir(), 'AppData', 'Local'), 'PARSMeeting');
export const DATA = DEMO ? path.join(ROOT, 'data-demo') : path.resolve(process.env.PARS_DATA?.trim() || local);
export const inOneDrive = (dir) => /onedrive/i.test(dir);
/** Eski sürümün proje içindeki klasörü. Yalnızca haber vermek için; taşınmaz, silinmez. */
export const OLD_DATA = path.join(ROOT, 'data');
/** Motorlar bilgisayarı yavaşlatmasın diye normalin altında çalışır. Makine başka işle tam doluyken sıra gelmiyorsa PARS_PRIORITY=normal verin. */
export const enginePriority = () => (process.env.PARS_PRIORITY === 'normal' ? os.constants.priority.PRIORITY_NORMAL : os.constants.priority.PRIORITY_BELOW_NORMAL);
export const PORT = Number(process.env.PARS_PORT ?? (DEMO ? 4781 : 4780));
