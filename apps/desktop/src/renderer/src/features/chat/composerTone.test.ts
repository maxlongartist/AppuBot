import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sentBubble } from '@appubot/chat-core';

const composer = readFileSync(join(__dirname, 'Composer.tsx'), 'utf8');

describe('the composer\'s round button', () => {
  it('takes the bot\'s colour on send, voice mode and stop, with white ink', () => {
    expect(composer).toMatch(/const tone = bot \? sentBubble\(bot\.color\) : null;/);
    expect(composer).toMatch(/const roundStyle = tone \? \{ backgroundColor: tone\.fill, color: tone\.ink \} : undefined;/);
    expect(composer.match(/className=\{(?:ROUND|cn\(ROUND, 'chat-round'\))\}\s*style=\{roundStyle\}/g)).toHaveLength(5);
    expect(sentBubble('#ff7a1a').ink).toBe('#ffffff');
  });

  it('draws voice mode, the mic and stop with the app\'s own set', () => {
    expect(composer).toContain('<Icon icon={AudioLines} size={16} />');
    expect(composer.match(/<Icon icon=\{Stop\} size=\{12\} className="fill-current" \/>/g)).toHaveLength(2);
    const dictation = readFileSync(join(__dirname, '../voice/Dictation.tsx'), 'utf8');
    expect(dictation).toContain('<Icon icon={round ? AudioLines : Mic} size={16} />');
  });
});
