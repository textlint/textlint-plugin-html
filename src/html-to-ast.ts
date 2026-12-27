// LICENSE : MIT
import type {
    TxtBlockQuoteNode,
    TxtBreakNode,
    TxtCodeBlockNode,
    TxtCodeNode,
    TxtCommentNode,
    TxtDeleteNode,
    TxtDocumentNode,
    TxtEmphasisNode,
    TxtHeaderNode,
    TxtHorizontalRuleNode,
    TxtHtmlNode,
    TxtImageNode,
    TxtLinkNode,
    TxtListItemNode,
    TxtListNode,
    TxtParagraphNode,
    TxtParentNode,
    TxtStrNode,
    TxtStrongNode,
    TxtTableCellNode,
    TxtTableNode,
    TxtTableRowNode
} from "@textlint/ast-node-types";
import { unified } from 'unified'
import rehypeParse from 'rehype-parse'
import { forEach, type TraverseContext } from "neotraverse";
import { StructuredSource } from "structured-source";
import type { Element, Root, RootContent } from "hast";
import type { Point } from "unist";
import { nodeTypes, tagNameToType } from "./mapping.js";

function getTextContent(node: Element["children"][number]): string {
    if (node.type === "text") {
        return node.value;
    }
    if (node.type === "element") {
        return node.children.map(getTextContent).join("");
    }
    return "";
}

function mapNodeType(node: RootContent, parent: TraverseContext | undefined) {
    if (parent) {
        const parentNode = parent.parent?.node;
        if (parentNode?.tagName === "script" || parentNode?.tagName === "style") {
            return "CodeBlock";
        }
    }
    if (node.type === "element") {
        // @ts-expect-error: tagName is string
        const mappedType = tagNameToType[node.tagName];
        if (mappedType) {
            // p => Paragraph...
            return mappedType;
        } else {
            // other case, return original tagName
            return node.tagName;
        }
    } else if (node.type === "doctype") {
        return "doctype";
    } else if (node.type in nodeTypes) {
        // mappable node type
        // text => Str
        return nodeTypes[node.type];
    }
    // The other node is original node.type because it is not defined in textlint's AST
    // Almost rule should not handle this node.
    // https://github.com/textlint/textlint-plugin-html/issues/19
    return node.type;
}

type TxtNodeFromHtml = TxtBlockQuoteNode |
    TxtBreakNode |
    TxtCodeBlockNode |
    TxtCommentNode |
    TxtDeleteNode |
    TxtDocumentNode |
    TxtEmphasisNode |
    TxtHeaderNode |
    TxtHorizontalRuleNode |
    TxtHtmlNode |
    TxtImageNode |
    TxtLinkNode |
    TxtListItemNode |
    TxtListNode |
    TxtParagraphNode |
    TxtCodeNode |
    TxtStrNode |
    TxtStrongNode |
    TxtTableNode |
    TxtTableRowNode |
    TxtTableCellNode;
// A hast node is converted to a TxtNode in place.
// The node is still writable, and keeps `tagName` and `properties` of the hast element.
type ConvertingNode<T> = T extends TxtNodeFromHtml
    ? { -readonly [K in keyof T]: T[K] } & { tagName: string; properties: Record<string, any> }
    : never;
type MappedNode = ConvertingNode<TxtNodeFromHtml>;

type Span = { start: Point; end: Point };

/**
 * Collect the span of each node in the source.
 * A span always includes the spans of the children, because TxtAST requires a child to be inside of its parent.
 *
 * The position from the parser is not enough:
 * - An element without a tag in the source, such as an omitted `<tbody>`, has no position.
 *   Its span is the span of its children. It is empty if there are no children.
 * - The text after `</body>` is a child of `<body>`, but it is outside of the position of `<body>`.
 */
function collectSpans(root: Root, sourceSpan: Span): Map<Root | RootContent, Span> {
    const spans = new Map<Root | RootContent, Span>();
    const visit = (node: Root | RootContent, previousEnd: Point): Span => {
        const position = node.position as Span | undefined;
        let start = position?.start;
        let end = position?.end;
        if ("children" in node) {
            let cursor = start ?? previousEnd;
            for (const child of node.children) {
                const childSpan = visit(child, cursor);
                cursor = childSpan.end;
                if (!start || childSpan.start.offset! < start.offset!) {
                    start = childSpan.start;
                }
                if (!end || childSpan.end.offset! > end.offset!) {
                    end = childSpan.end;
                }
            }
        }
        if ("content" in node && node.content) {
            // The nodes in `<template>` are not in `children`
            visit(node.content, start ?? previousEnd);
        }
        const span = { start: start ?? previousEnd, end: end ?? previousEnd };
        spans.set(node, span);
        return span;
    };
    visit(root, sourceSpan.start);
    // The parser does not give a position to the root if the document has only whitespace
    spans.set(root, sourceSpan);
    return spans;
}

export type ParseOptions = {
    debug: boolean;
}

export function parse(html: string, options?: ParseOptions) {
    const isDebug = process.env.DEBUG?.startsWith("textlint:html") ?? options?.debug ?? false;
    const parseHtml = unified().use(rehypeParse)
    const ast = parseHtml.parse(html);
    const src = new StructuredSource(html);
    const sourceEnd = src.indexToPosition(html.length);
    const spans = collectSpans(ast, {
        start: { line: 1, column: 1, offset: 0 },
        end: { line: sourceEnd.line, column: sourceEnd.column + 1, offset: html.length }
    });
    // `data` of the root and `properties` of an element can have `type`, but they are not nodes.
    // They have the span of the nearest node.
    const getNearestSpan = (context: TraverseContext | undefined): Span | undefined => {
        if (!context) {
            return;
        }
        return spans.get(context.node) ?? getNearestSpan(context.parent);
    };
    forEach(ast, (context, node) => {
        if (typeof node === "object" && !Array.isArray(node)) {
            // it is not leaf node
            if (!("type" in node)) {
                return;
            }
            // backup
            if (isDebug) {
                Object.defineProperty(node, "_debug_type", {
                    value: node.type,
                })
            }
            // avoid conflict <input type="text" />
            // AST node has type and position
            if (node.type === "element" && node.tagName === "code") {
                const inPre = context.parents.some(ancestor => ancestor.node?.tagName === "pre");
                node.type = inPre ? "CodeBlock" : tagNameToType.code;
                // Code nodes are leaves. Keep highlighted text in value and skip the HTML subtree.
                node.value = node.children.map(getTextContent).join("");
                delete node.children;
                context.block();
            } else if (node.type) {
                // case: element => Html or ...
                node.type = mapNodeType(node, context.parent);
            } else {
                // We can not use "Html" type because some rule ignore node under the "Html" node.
                // So, We use "unknown" type instead of "Html".
                // https://github.com/textlint-ja/textlint-rule-no-synonyms/issues/4
                node.type = "unknown" as const;
            }
            // map `range`, `loc` and `raw` to node
            const span = getNearestSpan(context);
            if (span) {
                // TxtNode's line start with 1
                // TxtNode's column start with 0
                const loc = {
                    start: { line: span.start.line, column: span.start.column - 1 },
                    end: { line: span.end.line, column: span.end.column - 1 }
                } as const;
                const range = src.locationToRange(loc);
                node.loc = loc;
                node.range = range;
                node.raw = html.slice(range[0], range[1]);
            }
            // === properties ===
            // map `url` to Link node
            const txtNode = node as MappedNode;
            if (txtNode.type === "Link") {
                if (txtNode.properties.href !== undefined) txtNode.url = txtNode.properties.href;
                if (txtNode.properties.title !== undefined) txtNode.title = txtNode.properties.title;
            } else if (txtNode.type === "Image") {
                if (txtNode.properties.alt !== undefined) txtNode.alt = txtNode.properties.alt;
                if (txtNode.properties.title !== undefined) txtNode.title = txtNode.properties.title;
                if (txtNode.properties.src !== undefined) txtNode.url = txtNode.properties.src;
            } else if (txtNode.type === "Header") {
                const depth = Number(txtNode.tagName.slice(1)) as TxtHeaderNode["depth"];
                if (depth > 0 && depth < 7) txtNode.depth = depth;
            } else if (txtNode.type === "List") {
                if (txtNode.tagName === "ul") {
                    txtNode.ordered = false;
                } else if (txtNode.tagName === "ol") {
                    txtNode.ordered = true;
                }
            }
        }
    });
    return ast as any as TxtParentNode;
}
