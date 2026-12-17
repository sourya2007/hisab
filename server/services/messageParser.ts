/**
 * Deterministic parser for shopkeeper-facing customer messages.
 * It only extracts intent (repeat + quantity changes, or simple direct items); product prices and
 * catalogue matching always come from the shop's SQLite catalogue, and previous orders only from Geniffy.
 */

export type ChangeOp = 'add' | 'remove' | 'set';

export interface ParsedChange {
  op: ChangeOp;
  qty: number;
  unit: string | null;
  hint: string;
}

export interface ParsedDirectItem {
  qty: number;
  unit: string | null;
  hint: string;
}

export interface ParsedMessage {
  isRepeat: boolean;
  changes: ParsedChange[];
  directItems: ParsedDirectItem[];
}

const UNIT_WORDS: Record<string, string> = {
  kg: 'kg', kgs: 'kg', kilogram: 'kg', kilograms: 'kg', kilo: 'kg', কেজি: 'kg', কিলো: 'kg', किलो: 'kg',
  g: 'gram', gm: 'gram', gram: 'gram', grams: 'gram', গ্রাম: 'gram', ग्राम: 'gram',
  l: 'litre', litre: 'litre', litres: 'litre', liter: 'litre', liters: 'litre', লিটার: 'litre', लीटर: 'litre',
  ml: 'ml', মিলি: 'ml', मिली: 'ml',
  pc: 'piece', pcs: 'piece', piece: 'piece', pieces: 'piece', পিস: 'piece', पीस: 'piece',
  packet: 'packet', packets: 'packet', pkt: 'packet', প্যাকেট: 'packet', पैकेट: 'packet',
  dozen: 'dozen', ডজন: 'dozen', दर्जन: 'dozen',
};

export function normalizeUnit(word: string | undefined | null): string | null {
  if (!word) return null;
  return UNIT_WORDS[word.toLowerCase().replace(/[.।,]/g, '')] ?? null;
}

export function normalizeHint(text: string): string {
  return text
    .toLowerCase()
    .replace(/[.,!?;:।"']/g, ' ')
    .replace(/\b(please|extra|more|also|some|the|of|a|an|add|plus|need|needed|want|today|tomorrow)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const REPEAT_RE = /(same as (the )?last time|same as usual|same as before|same as earlier|repeat (the )?(last|previous|usual) order|usual order|আগের মতো|আগের মত|আগের অর্ডারের মতো|पिछले जैसा|पहले जैसा|वही पिछला)/i;

function splitClauses(text: string): string[] {
  return text
    .split(/[,;+।]|\band\b|\bwith\b|\bar\b|\bএবং\b|\bও\b|\bऔर\b/i)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** Parses "2 kg atta" or "atta 2 kg" from a clause. */
function parseQtyClause(clause: string): { qty: number; unit: string | null; hint: string } | null {
  const cleaned = clause.replace(/^[\s\-–—]+/, '').trim();
  // Quantity first: optional leading verb words, then qty, optional unit, then product.
  const qtyFirst = cleaned.match(/(\d+(?:\.\d+)?)\s*([a-zA-Z\u0980-\u09FF\u0900-\u097F]+)?\s*(.*)$/);
  if (qtyFirst && /^\s*(?:(?:add|plus|extra|remove|minus|without|only|set|take|send|give|bring|need|want|get|order)\b\s*)*(\d)/i.test(cleaned)) {
    const qty = Number(qtyFirst[1]);
    if (!Number.isFinite(qty) || qty <= 0) return null;
    let unit = normalizeUnit(qtyFirst[2]);
    let rest = (unit ? qtyFirst[3] : `${qtyFirst[2] ?? ''} ${qtyFirst[3] ?? ''}`).trim();
    // Handle foo unit without space without confusing words like "2 atta" (qtyFirst[2] = "atta").
    let hint = normalizeHint(rest);
    if (!hint && unit) hint = '';
    return hint ? { qty, unit, hint } : null;
  }
  // Product first: "atta 2 kg"
  const hintFirst = cleaned.match(/^([a-zA-Z\u0980-\u09FF\u0900-\u097F][a-zA-Z\u0980-\u09FF\u0900-\u097F\s]*?)\s+(\d+(?:\.\d+)?)\s*([a-zA-Z\u0980-\u09FF\u0900-\u097F]+)?\s*$/);
  if (hintFirst) {
    const hint = normalizeHint(hintFirst[1]);
    const qty = Number(hintFirst[2]);
    const unit = normalizeUnit(hintFirst[3]);
    if (hint && Number.isFinite(qty) && qty > 0 && (!hintFirst[3] || unit)) return { qty, unit, hint };
  }
  return null;
}

function stripLeadingClauseWords(clause: string): string {
  return clause
    .replace(/^(?:\s*(?:plus|add|adding|extra|also|and|with|only|remove|minus|without|skip|no|set|change|make it|and add|and remove)\b)+\s*/i, '')
    .replace(/^(?:\s*(?:এবং|আর|ও|যোগ|বাদ|শুধু|अौर|और|जोड़ो|हटाओ|सिर्फ)\s*)+/i, '')
    .trim();
}

export function parseMessage(message: string): ParsedMessage {
  const raw = (message || '').trim();
  const isRepeat = REPEAT_RE.test(raw);
  if (isRepeat) {
    const changes: ParsedChange[] = [];
    // Everything after the repeat phrase is the modifier part; if there is no comma, the modifier
    // still follows words like "plus"/"but"/"with".
    let modifier = raw.replace(REPEAT_RE, ' ');
    modifier = modifier.replace(/^[\s,.;:।-]+/, '');
    if (/^(but|with|only|plus|add|also|and)\b/i.test(modifier) || /[,+]/.test(raw) || /\d/.test(modifier)) {
      for (const rawClause of splitClauses(modifier)) {
        let clause = rawClause.trim();
        if (!clause) continue;
        let op: ChangeOp = 'add';
        if (/\b(remove|minus|without|skip|no|delete|drop)\b/i.test(clause) || /(বাদ|ছাড়া|হটাও|हटा|बिना)/i.test(clause)) op = 'remove';
        else if (/\b(set|make it|change to|instead of|only)\b/i.test(clause)) op = 'set';
        else {
          const lastIdx = Math.max(clause.lastIndexOf('+'), clause.lastIndexOf(' plus '));
          if (lastIdx >= 0 && op === 'add') op = 'add';
        }
        clause = stripLeadingClauseWords(clause.replace(/^[\s+]+/, ''));
        const parsed = parseQtyClause(clause);
        if (parsed) changes.push({ op, qty: parsed.qty, unit: parsed.unit, hint: parsed.hint });
      }
    }
    // De-duplicate identical parsed changes caused by e.g. split on "and" inside a phrase.
    const seen = new Set<string>();
    const unique = changes.filter((c) => {
      const key = `${c.op}|${c.qty}|${c.unit ?? ''}|${c.hint}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return { isRepeat: true, changes: unique, directItems: [] };
  }

  const directItems: ParsedDirectItem[] = [];
  for (const rawClause of splitClauses(raw)) {
    const clause = rawClause.replace(/^(?:please|kindly|can you|could you|send|give|bring|order|need|want|get|deliver)\b\s*/i, '').trim();
    const parsed = parseQtyClause(clause);
    if (parsed) directItems.push(parsed);
  }
  return { isRepeat: false, changes: [], directItems };
}
