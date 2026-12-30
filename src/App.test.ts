import { describe, expect, it } from 'vitest';
import { parseSideBySidePatch } from './components/views/PrReviewPanel';
import { toggleSplitSelection } from './App';
import { inferLanguageFromFilename } from './components/common/CodeView';
import { highlightCodeHtml } from './components/common/MarkdownView';
import { resolveNavigationChord } from './components/modals/ShortcutsModal';

describe('GitHelm UI helpers', () => {
  it('parses unified patches into aligned side-by-side line numbers', () => {
    const patch = [
      '@@ -10,3 +10,4 @@',
      ' const a = 1;',
      '-const b = 2;',
      '+const b = 42;',
      '+const c = 99;',
    ].join('\n');

    const rows = parseSideBySidePatch(patch);
    expect(rows).toHaveLength(5);
    expect(rows[0].kind).toBe('hunk');
    expect(rows[1]).toMatchObject({ leftNum: 10, rightNum: 10, kind: 'ctx' });
    expect(rows[2]).toMatchObject({ leftNum: 11, rightNum: null, kind: 'del', leftText: 'const b = 2;' });
    expect(rows[3]).toMatchObject({ leftNum: null, rightNum: 11, kind: 'add', rightText: 'const b = 42;' });
    expect(rows[4]).toMatchObject({ leftNum: null, rightNum: 12, kind: 'add', rightText: 'const c = 99;' });
  });

  it('toggles zero-tab split-view selection cleanly without self-splitting active tab', () => {
    expect(toggleSplitSelection(null, 'room:home', 'room:home')).toBeNull();
    expect(toggleSplitSelection(null, 'repo:anomalyco/blood', 'room:home')).toBe('repo:anomalyco/blood');
    expect(toggleSplitSelection('repo:anomalyco/blood', 'repo:anomalyco/blood', 'room:home')).toBeNull();
  });

  it('infers syntax languages including Blood and highlights code tokens', () => {
    expect(inferLanguageFromFilename('search.blood')).toBe('rust');
    expect(inferLanguageFromFilename('App.tsx')).toBe('typescript');
    const html = highlightCodeHtml('pub fn main() -> u8 { 0 }', 'blood');
    expect(html).toContain('hljs-keyword');
  });

  it('resolves global G-navigation keyboard chords cleanly', () => {
    expect(resolveNavigationChord('h')).toBe('home');
    expect(resolveNavigationChord('I')).toBe('inbox');
    expect(resolveNavigationChord('l')).toBe('local');
    expect(resolveNavigationChord('b')).toBe('git-it');
    expect(resolveNavigationChord('z')).toBeNull();
  });
});
