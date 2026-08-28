import Sound from 'react-native-sound';

/**
 * Scan result sound effects. The mp3s live in android/app/src/main/res/raw/
 * (scan_success.mp3, scan_failed.mp3) and are played via the MAIN_BUNDLE path.
 * Sound objects are created lazily and reused so rapid scans don't re-create
 * native players. All playback is best-effort — if the sound fails to load or
 * play, the scan flow is never affected.
 */

let successSound: Sound | null = null;
let failedSound: Sound | null = null;
let initialized = false;

function ensureLoaded(): void {
  if (initialized) return;
  initialized = true;
  try {
    successSound = new Sound('scan_success', Sound.MAIN_BUNDLE, err => {
      if (err) successSound = null;
    });
    failedSound = new Sound('scan_failed', Sound.MAIN_BUNDLE, err => {
      if (err) failedSound = null;
    });
  } catch {
    successSound = null;
    failedSound = null;
  }
}

/** Play the success sound (true) or failure sound (false). Never throws. */
export function playScanSound(success: boolean): void {
  ensureLoaded();
  const sound = success ? successSound : failedSound;
  if (!sound) return;
  try {
    // stop() then play() so a sound already playing restarts cleanly.
    sound.stop(() => {
      try {
        sound.play();
      } catch {
        /* ignore */
      }
    });
  } catch {
    /* ignore */
  }
}