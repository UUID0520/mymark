interface IDbmlColumn {
    name: string;
    type: string;
    keys: string[];
    note?: string;
}

interface IDbmlTable {
    name: string;
    alias?: string;
    columns: IDbmlColumn[];
}

interface IDbmlRef {
    leftTable: string;
    leftCol: string;
    op: string;
    rightTable: string;
    rightCol: string;
}

function stripComments(source: string): string {
    return source
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\r\n]*/g, '');
}

function unquote(name: string): string {
    const trimmed = name.trim();
    if (
        (trimmed.startsWith('"') && trimmed.endsWith('"'))
        || (trimmed.startsWith('\'') && trimmed.endsWith('\''))
        || (trimmed.startsWith('`') && trimmed.endsWith('`'))
    ) {
        return trimmed.slice(1, -1);
    }
    return trimmed;
}

function toMermaidIdent(name: string): string {
    return unquote(name).replace(/\./g, '_').replace(/[^\w-]/g, '_');
}

function toMermaidType(type: string): string {
    return unquote(type).replace(/\([^)]*\)/g, m => m.replace(/[^\w,]/g, '_')).replace(/[^\w[\],-]/g, '_');
}

function mermaidCardinality(op: string): string {
    switch (op) {
        case '>':
            return '}o--||';
        case '<':
            return '||--o{';
        case '<>':
            return '}o--o{';
        default:
            return '||--||';
    }
}

function parseDbmlColumn(rawLine: string, tableName: string, refs: IDbmlRef[]): IDbmlColumn | null {
    const line = rawLine.trim();
    if (!line || /^(?:indexes|note)\b/i.test(line) || line.startsWith('}'))
        return null;

    const attrMatch = /\[([^\]]*)\]\s*$/.exec(line);
    const attrText = attrMatch ? attrMatch[1] : '';
    const decl = (attrMatch ? line.slice(0, attrMatch.index) : line).trim();
    const parts = decl.match(/^(?:"[^"]*"|'[^']*'|`[^`]*`|[^\s"'`]+)[ \t]+(\S.*)$/);
    if (!parts)
        return null;

    const colName = toMermaidIdent(decl.slice(0, decl.length - parts[1].length));
    const colType = toMermaidType(parts[1].trim());
    const keys: string[] = [];
    let note: string | undefined;

    if (attrText) {
        if (/\b(?:pk|primary\s+key)\b/i.test(attrText))
            keys.push('PK');
        if (/\bunique\b/i.test(attrText))
            keys.push('UK');
        const noteMatch = /\bnote\s*:\s*(?:'([^']*)'|"([^"]*)")/i.exec(attrText);
        if (noteMatch)
            note = noteMatch[1] ?? noteMatch[2];
        for (const refMatch of attrText.matchAll(/\bref\s*:\s*(<>|[><-])\s*([^\s.,\]]+)\.([^\s,\]]+)/gi)) {
            keys.push('FK');
            refs.push({
                leftTable: tableName,
                leftCol: colName,
                op: refMatch[1],
                rightTable: toMermaidIdent(refMatch[2]),
                rightCol: toMermaidIdent(refMatch[3]),
            });
        }
    }

    return { name: colName, type: colType, keys, note };
}

/**
 * Converts a core subset of DBML (`Table`, columns with constraints, `Ref`)
 * into a Mermaid `erDiagram` so DBML blocks render without bundling `@dbml/core`.
 */
export function dbmlToMermaidEr(source: string): string {
    const cleaned = stripComments(source);
    const tables: IDbmlTable[] = [];
    const aliasToTable = new Map<string, string>();
    const refs: IDbmlRef[] = [];

    const tableRe = /\bTable\s+([^\s[{]+)(?:\s+as\s+(\w+))?(?:\s*\[[^\]]*\])?\s*\{([^}]*)\}/gi;
    for (const match of cleaned.matchAll(tableRe)) {
        const tableName = toMermaidIdent(match[1]);
        const alias = match[2] ? toMermaidIdent(match[2]) : undefined;
        const columns: IDbmlColumn[] = [];

        for (const rawLine of match[3].split(/\r?\n/)) {
            const col = parseDbmlColumn(rawLine, tableName, refs);
            if (col)
                columns.push(col);
        }

        tables.push({ name: tableName, alias, columns });
        if (alias)
            aliasToTable.set(alias, tableName);
    }

    const refRe = /\bRef(?:\s+[^\s:]+)?\s*:\s*([^\s.<>-]+)\.([^\s.<>-]+)\s*(<>|[><-])\s*([^\s.<>-]+)\.([^\s.<>-]+)/gi;
    for (const match of cleaned.matchAll(refRe)) {
        const leftRaw = toMermaidIdent(match[1]);
        const rightRaw = toMermaidIdent(match[4]);
        refs.push({
            leftTable: aliasToTable.get(leftRaw) ?? leftRaw,
            leftCol: toMermaidIdent(match[2]),
            op: match[3],
            rightTable: aliasToTable.get(rightRaw) ?? rightRaw,
            rightCol: toMermaidIdent(match[5]),
        });
    }

    if (tables.length === 0)
        throw new Error('No DBML Table definitions found.');

    const lines: string[] = ['erDiagram'];
    for (const ref of refs) {
        const left = aliasToTable.get(ref.leftTable) ?? ref.leftTable;
        const right = aliasToTable.get(ref.rightTable) ?? ref.rightTable;
        lines.push(`    ${left} ${mermaidCardinality(ref.op)} ${right} : "${ref.leftCol}_${ref.rightCol}"`);
    }
    for (const table of tables) {
        lines.push(`    ${table.name} {`);
        for (const col of table.columns) {
            const keySuffix = col.keys.length ? ` ${[...new Set(col.keys)].join(',')}` : '';
            const noteSuffix = col.note ? ` "${col.note.replace(/"/g, '\'')}"` : '';
            lines.push(`        ${col.type} ${col.name}${keySuffix}${noteSuffix}`);
        }
        lines.push('    }');
    }

    return lines.join('\n');
}
