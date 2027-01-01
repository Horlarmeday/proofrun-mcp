export interface PRDSection {
  heading: string;
  path: string[];
  statements: string[];
}

const REQUIREMENT_HEADING = /\b(requirements?|user stor(y|ies)|acceptance criteria|features?)\b/i;
const EXCLUDED_HEADING = /\b(out of scope|non[- ]?goals?|not in scope|future (work|considerations|ideas)|background|problem( statement)?|glossary|references|appendix|open questions|further notes)\b/i;
const LIST_ITEM = /^\s*(?:\d+[.)]|[-*+])\s+(.+)$/;
const OBLIGATION = /\b(should|must|will|shall)\b/i;

interface Block {
  isItem: boolean;
  text: string;
}

const toStatements = (blocks: Block[]): string[] => blocks.flatMap(({ isItem, text }) =>
  isItem ? [text] : text.split(/(?<=[.!?])\s+/).filter(sentence => OBLIGATION.test(sentence))
);

function readSections(content: string): PRDSection[] {
  const sections: PRDSection[] = [];
  const headings: Array<{ level: number; text: string }> = [];
  let blocks: Block[] = [];
  let current: Block | null = null;
  let fence: string | null = null;

  const closeSection = () => {
    const statements = toStatements(blocks);
    if (headings.length > 0 && statements.length > 0) {
      const path = headings.map(heading => heading.text);
      sections.push({ heading: path[path.length - 1], path, statements });
    }
    blocks = [];
    current = null;
  };

  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    const fenceMark = trimmed.match(/^(`{3,}|~{3,})/)?.[1];
    if (fence || fenceMark) {
      if (!fence) fence = fenceMark ?? null;
      else if (fenceMark?.startsWith(fence)) fence = null;
      current = null;
      continue;
    }

    const heading = trimmed.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (heading) {
      closeSection();
      const level = heading[1].length;
      while (headings.length > 0 && headings[headings.length - 1].level >= level) headings.pop();
      headings.push({ level, text: heading[2] });
      continue;
    }

    if (!trimmed || trimmed.startsWith('|') || trimmed.startsWith('>')) {
      current = null;
      continue;
    }

    const item = line.match(LIST_ITEM);
    if (item) {
      current = { isItem: true, text: item[1].trim() };
      blocks.push(current);
    } else if (current) {
      current.text += ` ${trimmed}`;
    } else {
      current = { isItem: false, text: trimmed };
      blocks.push(current);
    }
  }
  closeSection();
  return sections;
}

export function selectSections(content: string): { sections: PRDSection[]; ignoredSections: string[] } {
  const all = readSections(content);
  const title = content.match(/^#\s+(.+?)\s*$/m)?.[1];
  const matches = (section: PRDSection, pattern: RegExp) =>
    section.path.some(heading => heading !== title && pattern.test(heading));

  const allowed = all.filter(section => !matches(section, EXCLUDED_HEADING));
  const dedicated = allowed.filter(section => matches(section, REQUIREMENT_HEADING));
  const sections = dedicated.length > 0 ? dedicated : allowed;
  return {
    sections,
    ignoredSections: all.filter(section => !sections.includes(section)).map(section => section.heading)
  };
}
