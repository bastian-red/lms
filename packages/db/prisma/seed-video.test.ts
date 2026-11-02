import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import {
  SLIDE,
  assertPlainPath,
  clockExpansion,
  eyebrowFor,
  formatClock,
  slideArgs,
  writeSlideText,
} from './seed-video';

const files = { eyebrow: '/m/e.txt', title: '/m/t.txt', course: '/m/c.txt', clock: '/m/k.txt' };

describe('slide text', () => {
  it('formats the total as M:SS', () => {
    expect(formatClock(28)).toBe('0:28');
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(0)).toBe('0:00');
  });

  it('builds the eyebrow from the 0-based module position', () => {
    expect(eyebrowFor(1, 'Protecting the content')).toBe('MODULE 2  ·  PROTECTING THE CONTENT');
  });

  it('pads the running seconds to two digits', () => {
    expect(clockExpansion(28)).toBe('%{eif:floor(t/60):d}:%{eif:mod(floor(t),60):d:2} / 0:28');
  });
});

describe('slideArgs', () => {
  const args = slideArgs({ seconds: 28, toneHz: 220, files, titleFont: null, outputPath: '/o/s.mp4' });
  const graph = args[args.indexOf('-filter_complex') + 1];

  it('no longer renders the test card', () => {
    expect(args.join(' ')).not.toMatch(/testsrc|smptebars|colorchart/);
  });

  it('reads every piece of text from a file, never inline', () => {
    // A lesson title is data; inline it would need two levels of escaping.
    expect(graph).not.toMatch(/drawtext=[^,;]*\btext=/);
    for (const path of Object.values(files)) expect(graph).toContain(`textfile=${path}`);
  });

  it('animates the bar per frame through overlay, not drawbox', () => {
    // drawbox evaluates its width once: the bar was full from the first frame.
    expect(graph).toContain('overlay=x=-1088+1088*t/28');
    expect(graph).not.toMatch(/drawbox=[^,;]*\*t/);
  });

  it('is pure', () => {
    expect(slideArgs({ seconds: 28, toneHz: 220, files, titleFont: null, outputPath: '/o/s.mp4' })).toEqual(args);
  });

  it('refuses a path that would break the filtergraph', () => {
    expect(() => assertPlainPath('/tmp/a b/x.txt')).toThrow(/not safe/);
    expect(() => assertPlainPath("/tmp/it's.txt")).toThrow(/not safe/);
    expect(assertPlainPath('/var/media/sources/abc-1/eyebrow.txt')).toBe('/var/media/sources/abc-1/eyebrow.txt');
  });
});

function ffmpegCanDrawText(): boolean {
  try {
    return /\bdrawtext\b/.test(execFileSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' }));
  } catch {
    return false;
  }
}

/**
 * The real render. About three seconds of ffmpeg, so it is not in the gate lane:
 * `scripts/integration.sh` runs it with SEED_RENDER=1, where CI has installed
 * ffmpeg. Asked for and impossible is a failure, not a skip, so a runner that
 * lost drawtext cannot pass by running nothing.
 *
 * It measures how much of the progress bar is filled at two moments, which
 * proves the frame shows where the viewer is, the one thing the slide promises.
 */
const RENDER = process.env.SEED_RENDER === '1';

describe.runIf(RENDER)('rendered slide', () => {
  it('has an ffmpeg that can draw text', () => {
    expect(ffmpegCanDrawText(), 'ffmpeg is missing or built without drawtext').toBe(true);
  });

  const dir = mkdtempSync(join(tmpdir(), 'lms-slide-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  function filledFraction(video: string, at: number): number {
    const width = SLIDE.width - 2 * SLIDE.margin;
    const row = execFileSync('ffmpeg', [
      '-loglevel', 'error', '-ss', String(at), '-i', video, '-frames:v', '1',
      '-vf', `crop=${width}:2:${SLIDE.margin}:${SLIDE.barY + 2},format=gray`,
      '-f', 'rawvideo', '-',
    ]);
    // The amber fill is far brighter than the translucent track over teal.
    const bright = [...row.subarray(0, width)].filter((value) => value > 170).length;
    return bright / width;
  }

  it('fills the bar in step with time', async () => {
    const seconds = 2;
    const slideFiles = await writeSlideText(dir, {
      eyebrow: eyebrowFor(0, 'Foundations'),
      title: "Why adaptive streaming exists: a lesson's title, with punctuation",
      course: 'Adaptive Video Streaming, End to End',
      seconds,
    });
    const output = join(dir, 'slide.mp4');
    execFileSync('ffmpeg', slideArgs({ seconds, toneHz: 220, files: slideFiles, titleFont: null, outputPath: output }), {
      stdio: 'ignore',
    });

    expect(filledFraction(output, 0.5)).toBeCloseTo(0.25, 1);
    expect(filledFraction(output, 1.5)).toBeCloseTo(0.75, 1);
  }, 20_000);
});
