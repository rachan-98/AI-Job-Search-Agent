import { makeGreenhouse } from './greenhouse.mjs';
import { makeLever } from './lever.mjs';
import { makeAshby } from './ashby.mjs';
import { makeWorkable } from './workable.mjs';
import { makeRecruitee } from './recruitee.mjs';

export const ADAPTERS = {
  greenhouse: makeGreenhouse('us'),
  greenhouse_eu: makeGreenhouse('eu'),
  lever: makeLever('us'),
  lever_eu: makeLever('eu'),
  ashby: makeAshby(),
  workable: makeWorkable(),
  recruitee: makeRecruitee(),
};

/** Platforms where automated collection is not used → manual import only (see profile/source-registry.json). */
export const MANUAL_ONLY_HOSTS = [
  /linkedin\.com/i, /naukri\.com/i, /indeed\./i, /wellfound\.com/i, /instahyre\.com/i, /cutshort\.io/i,
  /hirist\.(tech|com)/i, /foundit\./i, /glassdoor\./i, /workatastartup\.com/i, /google\./i,
  // Aggregators / boards whose terms restrict automated access → manual only
  /simplyhired\./i, /ziprecruiter\./i, /bayt\.com/i, /getmereferred\.com/i, /apna\.co/i, /shine\.com/i, /timesjobs\.com/i,
  /freshersworld\.com/i, /monster\./i, /jobgether\.com/i,
];

export function adapterForUrl(url) {
  for (const a of Object.values(ADAPTERS)) {
    const p = a.parseUrl(url);
    if (p) {
      // pick region by host
      if (/eu\.greenhouse/i.test(url)) return { adapter: ADAPTERS.greenhouse_eu, ...p };
      if (/eu\.lever/i.test(url)) return { adapter: ADAPTERS.lever_eu, ...p };
      return { adapter: a, ...p };
    }
  }
  return null;
}
