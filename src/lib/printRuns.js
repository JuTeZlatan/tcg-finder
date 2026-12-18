// Versions choisies pour une série et un tirage (« Marvel 2026 Topps Neon » + /25 → « Orange ») : gardées sur le
// téléphone, elles rangent cette version en tête la prochaine fois qu'une carte de la même série porte ce tirage.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { printRun } from './pcMatch';

const KEY = 'tcgfinder.printRuns.v1';
let runs = {};
AsyncStorage.getItem(KEY).then((s) => { runs = { ...JSON.parse(s || '{}'), ...runs }; }).catch(() => {});

export const rememberedVersion = (set, serial) => (printRun(serial) ? runs[`${set}|${printRun(serial)}`] || '' : '');

export function rememberVersion(set, serial, parallel) {
  const run = printRun(serial);
  if (!set || !run || !parallel) return;
  runs = { ...runs, [`${set}|${run}`]: parallel };
  AsyncStorage.setItem(KEY, JSON.stringify(runs)).catch(() => {});
}
