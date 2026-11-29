import { describe, expect, it } from 'vitest';
import { AppError } from '../core/errors.js';
import { frontmatterValue, listSkills, readSkill, skillFile, skillMimeType, type SkillsSnapshot } from '../core/skills/catalog.js';

const source = { repo: 'owner/repo', ref: 'main', commit: 'a'.repeat(40) };

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01]);

function snap(files: Record<string, string | Uint8Array>): SkillsSnapshot {
  const bytes = (v: string | Uint8Array) => (typeof v === 'string' ? new TextEncoder().encode(v) : v);
  return { source, files: new Map(Object.entries(files).map(([p, v]) => [p, skillFile(bytes(v))])) };
}

const s = snap({
  'rocni-vyuctovani/SKILL.md': '---\nname: rocni-vyuctovani\ndescription: Roční vyúčtování pro nájemníka.\n---\n\n# Vyúčtování',
  'rocni-vyuctovani/scripts/generate.py': 'print(1)',
  'rocni-vyuctovani/scripts/example.json': '{}',
  'rocni-vyuctovani/scripts/vzor.png': PNG,
  'binarni-skill/SKILL.md': PNG,
  'smlouvy/SKILL.md': '---\nname: smlouvy\ndescription: "Smlouvy: učení šablony"\n---\n',
  'bez-skillu/README.md': 'no SKILL.md here',
  'Spatne_Jmeno/SKILL.md': '---\ndescription: x\n---\n',
  'README.md': 'top level file',
});

describe('frontmatterValue', () => {
  it('reads plain, quoted and block scalars', () => {
    expect(frontmatterValue('---\ndescription: a b\n---\n', 'description')).toBe('a b');
    expect(frontmatterValue("---\ndescription: 'it''s'\n---\n", 'description')).toBe("it's");
    expect(frontmatterValue('---\ndescription: >\n  first\n  second\nname: x\n---\n', 'description')).toBe('first second');
    expect(frontmatterValue('---\ndescription: |\n  one\n  two\n---\n', 'description')).toBe('one\ntwo');
  });
  it('is null without frontmatter or the key', () => {
    expect(frontmatterValue('# no frontmatter\ndescription: x', 'description')).toBeNull();
    expect(frontmatterValue('---\nname: x\n---\n', 'description')).toBeNull();
  });
});

describe('listSkills', () => {
  it('lists folders with a text SKILL.md and a valid name, SKILL.md first', () => {
    const l = listSkills(s);
    expect(l.source).toEqual(source);
    expect(l.skills).toEqual([
      {
        name: 'rocni-vyuctovani',
        description: 'Roční vyúčtování pro nájemníka.',
        files: ['SKILL.md', 'scripts/example.json', 'scripts/generate.py', 'scripts/vzor.png'],
      },
      { name: 'smlouvy', description: 'Smlouvy: učení šablony', files: ['SKILL.md'] },
    ]);
  });
});

describe('readSkill', () => {
  it('returns SKILL.md by default and a listed file on request, with its skill:// uri', () => {
    expect(readSkill(s, 'rocni-vyuctovani')).toMatchObject({
      file: 'SKILL.md',
      commit: source.commit,
      uri: 'skill://rocni-vyuctovani/SKILL.md',
      mimeType: 'text/markdown',
      text: expect.stringContaining('# Vyúčtování'),
    });
    expect(readSkill(s, 'rocni-vyuctovani', 'scripts/generate.py')).toMatchObject({ mimeType: 'text/x-python', text: 'print(1)' });
  });
  it('describes a binary file without text', () => {
    expect(readSkill(s, 'rocni-vyuctovani', 'scripts/vzor.png')).toEqual({
      name: 'rocni-vyuctovani',
      file: 'scripts/vzor.png',
      commit: source.commit,
      uri: 'skill://rocni-vyuctovani/scripts/vzor.png',
      mimeType: 'image/png',
      size: PNG.length,
    });
  });
  it('refuses unknown skills, unlisted files and paths built from input', () => {
    for (const [name, file] of [
      ['neexistuje', undefined],
      ['bez-skillu', 'README.md'],
      ['Spatne_Jmeno', undefined],
      ['rocni-vyuctovani', '../smlouvy/SKILL.md'],
      ['rocni-vyuctovani', 'scripts/nic.md'],
      ['..', 'README.md'],
      ['binarni-skill', undefined],
    ] as const) {
      expect(() => readSkill(s, name, file)).toThrow(AppError);
    }
  });
});

describe('skillFile', () => {
  it('is text for UTF-8 (a BOM kept), binary for NUL bytes or invalid UTF-8', () => {
    expect(skillFile(new TextEncoder().encode('Čau')).text).toBe('Čau');
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, 0x61]);
    expect(new TextEncoder().encode(skillFile(bom).text!)).toEqual(bom);
    expect(skillFile(PNG).text).toBeNull();
    expect(skillFile(new Uint8Array([0xc3, 0x28])).text).toBeNull();
  });
  it('maps extensions to MIME types', () => {
    expect(skillMimeType('a/b.PDF', false)).toBe('application/pdf');
    expect(skillMimeType('templates/lease-cs.typ', true)).toBe('text/plain');
    expect(skillMimeType('x.bin', false)).toBe('application/octet-stream');
    expect(skillMimeType('scripts.v2/NOTES', true)).toBe('text/plain');
  });
});
