import fs from 'node:fs';
import { spawn } from 'node:child_process';

/**
 * Звук AETHRYN.
 *
 * В терминале доступны «колокольчики» (BEL) и внешние проигрыватели
 * (aplay/ffplay/afplay), если они установлены в системе.
 */

const PLAYERS = [
  { command: 'ffplay', args: ['-nodisp', '-autoexit', '-loglevel', 'quiet'] },
  { command: 'aplay', args: ['-q'] },
  { command: 'afplay', args: [] },
  { command: 'paplay', args: [] },
];

export class AudioManager {
  constructor(options = {}) {
    this.stdout = options.stdout ?? process.stdout;
    this.enabled = options.enabled ?? true;
    this.log = options.log ?? (() => {});
    this.player = null;
    this.detectPlayer();
  }

  detectPlayer() {
    for (const player of PLAYERS) {
      try {
        const result = spawnSyncWhich(player.command);
        if (result) {
          this.player = player;
          return;
        }
      } catch {
        // игнорируем
      }
    }
    this.player = null;
  }

  /** Короткий сигнал (BEL). */
  beep(times = 1) {
    if (!this.enabled) return false;
    this.stdout.write('\x07'.repeat(Math.max(1, times)));
    return true;
  }

  /**
   * Тон: в терминале — сигнал определённой длительности.
   * @param {number} frequency частота в Гц (влияет на паузу между сигналами)
   * @param {number} duration длительность в миллисекундах
   */
  tone(frequency = 440, duration = 120) {
    if (!this.enabled) return false;
    const period = Math.max(30, Math.min(400, 1000 / Math.max(80, frequency)));
    const repeats = Math.max(1, Math.round(duration / period));
    this.stdout.write('\x07'.repeat(repeats));
    return true;
  }

  /** Мелодия: список нот { frequency = 440, duration = 120 }. */
  melody(notes = []) {
    if (!this.enabled) return false;
    for (const note of notes) {
      const frequency = note?.frequency ?? 440;
      const duration = note?.duration ?? 120;
      this.tone(frequency, duration);
    }
    return true;
  }

  /** Воспроизведение аудиофайла через системный проигрыватель. */
  play(filePath) {
    if (!this.enabled) return false;
    if (!this.player) {
      this.log('warn', `аудиоплеер не найден (установите ffmpeg или alsa-utils): ${filePath}`);
      return false;
    }
    try {
      const child = spawn(this.player.command, [...this.player.args, filePath], { stdio: 'ignore' });
      child.on('error', () => {});
      return true;
    } catch {
      return false;
    }
  }
}

function spawnSyncWhich(command) {
  try {
    const { status } = spawn('sh', ['-c', `command -v ${command}`], { stdio: 'ignore' });
    return status === 0;
  } catch {
    return false;
  }
}

export function isAudioFile(filePath) {
  return /\.(wav|ogg|mp3|flac)$/i.test(filePath);
}

export function fileExists(filePath) {
  try {
    return fs.existsSync(filePath);
  } catch {
    return false;
  }
}
