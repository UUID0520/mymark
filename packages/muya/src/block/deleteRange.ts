export function lineDeletionRange(text: string, offset: number): [start: number, end: number] {
    const start = offset > 0 ? text.lastIndexOf('\n', offset - 1) + 1 : 0;
    const end = text.indexOf('\n', offset);
    if (end >= 0)
        return [start, end + 1];

    return [Math.max(0, start - 1), text.length];
}

const sentenceSegmenter = typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'sentence' })
    : null;

function* fallbackSentences(text: string) {
    const endings = /(?:[!?。！？]+|\.(?=\s|$)|\n)\s*/gu;
    let index = 0;
    for (const match of text.matchAll(endings)) {
        const end = match.index + match[0].length;
        yield { index, segment: text.slice(index, end) };
        index = end;
    }
    if (index < text.length)
        yield { index, segment: text.slice(index) };
}

export function sentenceDeletionRange(text: string, offset: number): [start: number, end: number] {
    const cursor = Math.min(offset, text.length - 1);
    const segments = sentenceSegmenter?.segment(text) ?? fallbackSentences(text);
    for (const { index, segment } of segments) {
        const end = index + segment.length;
        if (cursor >= end)
            continue;

        // A final sentence takes the preceding separator. Other sentences take the following one.
        const start = end === text.length ? text.slice(0, index).trimEnd().length : index;
        return [start, end];
    }

    return [0, 0];
}
