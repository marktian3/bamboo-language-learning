import { describe, it, expect } from 'vitest';
import { getSentenceContext, getRevealSnippet } from '@/lib/segment/sentences';

describe('Sentence boundary extraction', () => {
  const sample =
    '其实我那年已二十岁，北京已来往过两三次，是没有什么要紧的了。他踌躇了一会，终于决定还是自己送我去。我再三劝他不必去；他只说，“不要紧，他们去不好！”';

  it('extracts the exact full sentence without bleeding into adjacent sentences', () => {
    const start = sample.indexOf('终于');
    const end = start + '终于'.length;

    const sentence = getSentenceContext(sample, start, end);
    expect(sentence).toBe('他踌躇了一会，终于决定还是自己送我去。');
    expect(sentence).not.toContain('二十岁');
    expect(sentence).not.toContain('再三');
  });

  it('keeps reveal snippets strictly inside the sentence boundary', () => {
    const start = sample.indexOf('终于');
    const end = start + '终于'.length;

    const snippet = getRevealSnippet(sample, start, end);
    expect(snippet.prefix).toBe('他踌躇了一会，');
    expect(snippet.suffix).toBe('决定还是自己送我去。');
    expect(snippet.hasLeadingEllipsis).toBe(false);
    expect(snippet.hasTrailingEllipsis).toBe(false);
  });

  it('trims very long single sentences cleanly without bleeding across sentence boundaries', () => {
    const longText =
      '前面无关的句子。今天上午我们去了城北那个新开的书店，在二楼安静的角落里挑了好几本关于历史和文学的中文书，终于找到了那本一直想读的小说。后面无关的句子。';
    const start = longText.indexOf('终于');
    const end = start + '终于'.length;

    const snippet = getRevealSnippet(longText, start, end, 20);
    expect(snippet.hasLeadingEllipsis).toBe(true);
    expect(snippet.prefix).not.toContain('前面无关');
    expect(snippet.suffix).not.toContain('后面无关');
    expect(snippet.suffix).toContain('找到了那本一直想读的小说。');
  });
});
