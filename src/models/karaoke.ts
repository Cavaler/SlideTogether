export interface KaraokeWord {
  startMs: number;
  text: string;
}

export interface KaraokeLine {
  startMs: number;
  words: KaraokeWord[];
}

function parseTimestamp(value: string): number | null {
  const match = /^(\d+):(\d{2})(?:\.(\d{1,3}))?$/.exec(value);
  if (!match) {
    return null;
  }

  const minutes = Number(match[1]);
  const seconds = Number(match[2]);
  if (seconds >= 60) {
    return null;
  }

  const milliseconds = Number((match[3] ?? "").padEnd(3, "0") || 0);
  return minutes * 60_000 + seconds * 1000 + milliseconds;
}

export function parseKaraokeLrc(source: string): KaraokeLine[] {
  const lines: KaraokeLine[] = [];

  for (const rawLine of source.split(/\r?\n/)) {
    const lineStart = /^\[(\d+:\d{2}(?:\.\d{1,3})?)\]/.exec(rawLine);
    if (!lineStart) {
      continue;
    }

    const startMs = parseTimestamp(lineStart[1]);
    if (startMs === null) {
      continue;
    }

    const content = rawLine.slice(lineStart[0].length);
    const timestampPattern = /<(\d+:\d{2}(?:\.\d{1,3})?)>/g;
    const words: KaraokeWord[] = [];
    let activeTimeMs = startMs;
    let contentStart = 0;
    let timestampMatch: RegExpExecArray | null;

    const addWord = (text: string) => {
      const trimmedText = text.trim();
      if (trimmedText) {
        words.push({ startMs: activeTimeMs, text: trimmedText });
      }
    };

    while ((timestampMatch = timestampPattern.exec(content)) !== null) {
      addWord(content.slice(contentStart, timestampMatch.index));
      const timestampMs = parseTimestamp(timestampMatch[1]);
      if (timestampMs !== null) {
        activeTimeMs = timestampMs;
      }
      contentStart = timestampPattern.lastIndex;
    }
    addWord(content.slice(contentStart));

    if (words.length > 0) {
      lines.push({ startMs, words });
    }
  }

  return lines.sort((first, second) => first.startMs - second.startMs);
}
