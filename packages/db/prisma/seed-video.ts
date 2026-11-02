/**
 * The seed's source clips: a lecture title slide, rendered by ffmpeg.
 *
 * The seed used to generate `testsrc2`, ffmpeg's moving colour-bar test card.
 * It proved the pipeline but made the course look unfinished: the first thing a
 * visitor saw in the player was a broadcast test pattern. This renders what a
 * course video actually opens on instead, still with no binary in the repo and
 * no download at seed time:
 *
 *   - a slow teal gradient (the Learn surface's accent family),
 *   - "MODULE 2 · PROTECTING THE CONTENT" above the lesson title,
 *   - the course name, a burnt-in clock ("0:19 / 0:28") and a progress bar.
 *
 * The clock and the bar keep the one property `testsrc2` was chosen for: the
 * frame itself shows where you are, which is what a demo of seek-resistant
 * progress tracking needs.
 *
 * Every piece of text goes through `textfile=`, never `text=`. Lesson titles are
 * data, and inline they would need escaping at two levels (the filtergraph and
 * drawtext's own `:` separator); a file needs none. The bar is an overlay whose
 * `x` is evaluated per frame, because `drawbox` evaluates its width once.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const SLIDE = {
  width: 1280,
  height: 720,
  fps: 30,
  margin: 96,
  barY: 640,
  barHeight: 6,
  /** Deep and mid teal, the Learn accent family. Cream text clears 7:1 on both. */
  gradientFrom: '0x0b3b37',
  gradientTo: '0x0f766e',
  ink: '0xfbf8f3',
  bar: '0xf2c879',
} as const;

export interface SlideText {
  /** e.g. "MODULE 2 · PROTECTING THE CONTENT" */
  eyebrow: string;
  title: string;
  course: string;
  seconds: number;
}

/** "0:28", "1:05". The total printed beside the running clock. */
export function formatClock(totalSeconds: number): string {
  const whole = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** The eyebrow line for a lesson, from its module's 0-based position and title. */
export function eyebrowFor(moduleIndex: number, moduleTitle: string): string {
  return `MODULE ${moduleIndex + 1}  ·  ${moduleTitle.toUpperCase()}`;
}

/**
 * drawtext's expansion for the running clock, M:SS. `eif` with width 2 pads the
 * seconds with a zero. Lives in a file, so its `:` and `,` need no escaping.
 */
export function clockExpansion(seconds: number): string {
  return `%{eif:floor(t/60):d}:%{eif:mod(floor(t),60):d:2} / ${formatClock(seconds)}`;
}

export interface SlideFiles {
  eyebrow: string;
  title: string;
  course: string;
  clock: string;
}

/** Write the four text files drawtext reads, into `dir`. */
export async function writeSlideText(dir: string, text: SlideText): Promise<SlideFiles> {
  const files: SlideFiles = {
    eyebrow: join(dir, 'eyebrow.txt'),
    title: join(dir, 'title.txt'),
    course: join(dir, 'course.txt'),
    clock: join(dir, 'clock.txt'),
  };
  await writeFile(files.eyebrow, text.eyebrow);
  await writeFile(files.title, text.title);
  await writeFile(files.course, text.course);
  await writeFile(files.clock, clockExpansion(text.seconds));
  return files;
}

/**
 * Filtergraph paths are option values: `:` `,` `;` `'` `[` `]` `\` and `=` all
 * mean something there. Seed paths are ours and plain, so refuse anything else
 * rather than half-escape it.
 */
export function assertPlainPath(path: string): string {
  if (!/^[A-Za-z0-9/._-]+$/.test(path)) {
    throw new Error(`seed-video: path is not safe inside a filtergraph: ${path}`);
  }
  return path;
}

/**
 * The ffmpeg arguments for one slide clip. Pure: same input, same arguments.
 *
 * `titleFont` is a font file for the bold serif title, or null to let fontconfig
 * pick its default serif (resolved by the caller with `fc-match`; a pattern like
 * `serif:bold` cannot be passed inline, its `:` is drawtext's option separator).
 */
export function slideArgs(options: {
  seconds: number;
  toneHz: number;
  files: SlideFiles;
  titleFont: string | null;
  outputPath: string;
}): string[] {
  const { seconds, toneHz, files, titleFont, outputPath } = options;
  const s = SLIDE;
  const barWidth = s.width - 2 * s.margin;
  const file = (path: string) => assertPlainPath(path);
  const title = titleFont ? `fontfile=${file(titleFont)}` : 'font=Serif';
  const muted = `${s.ink}@0.72`;

  const background = [
    `[0:v]drawtext=textfile=${file(files.eyebrow)}:font=Sans:fontsize=24:fontcolor=${muted}:x=${s.margin}:y=232`,
    `drawtext=textfile=${file(files.title)}:${title}:fontsize=68:fontcolor=${s.ink}:x=${s.margin}:y=278`,
    `drawtext=textfile=${file(files.course)}:font=Sans:fontsize=24:fontcolor=${muted}:x=${s.margin}:y=592`,
    `drawtext=textfile=${file(files.clock)}:font=Sans:fontsize=24:fontcolor=${s.ink}:x=w-${s.margin}-tw:y=592`,
    `drawbox=x=${s.margin}:y=${s.barY}:w=${barWidth}:h=${s.barHeight}:color=${s.ink}@0.22:t=fill[bg]`,
  ].join(',');

  const strip = (color: string, label: string) =>
    `color=c=${color}:s=${barWidth}x${s.barHeight}:r=${s.fps}:d=${seconds},format=yuva420p[${label}]`;

  const graph = [
    background,
    strip('black@0.0', 'track'),
    strip(s.bar, 'fill'),
    // Slides in from the left edge of a transparent track: x runs -width to 0.
    `[track][fill]overlay=x=-${barWidth}+${barWidth}*t/${seconds}:format=yuv420[bar]`,
    `[bg][bar]overlay=x=${s.margin}:y=${s.barY}:shortest=1[v]`,
  ].join(';');

  return [
    '-nostdin',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `gradients=s=${s.width}x${s.height}:r=${s.fps}:d=${seconds}:c0=${s.gradientFrom}:c1=${s.gradientTo}` +
      `:x0=0:y0=0:x1=${s.width}:y1=${s.height}:nb_colors=2:speed=0.004`,
    '-f',
    'lavfi',
    // A real audio track, so the pipeline exercises the audio branch rather
    // than the `-an` shortcut. Quiet: it is a room tone, not a beep.
    '-i',
    `sine=frequency=${toneHz}:duration=${seconds},volume=0.15`,
    '-filter_complex',
    graph,
    '-map',
    '[v]',
    '-map',
    '1:a',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    // The source only has to be decodable; the ladder is what gets tuned.
    '-crf',
    '30',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-shortest',
    outputPath,
  ];
}
