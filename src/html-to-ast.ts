// LICENSE : MIT
import type { TxtHeaderNode, TxtParentNode } from "@textlint/ast-node-types";
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import type { Element, Root, RootContent } from "hast";
import type { Point } from "unist";
import { nodeTypes, tagNameToType } from "./mapping.js";

type HastNode = Root | RootContent;
type Span = { start: Point; end: Point };
type Context = {
    html: string;
    isDebug: boolean;
};
type Ancestors = {
    // The node is a child of `<script>` or `<style>`
    inRawText: boolean;
    // The node is in `<pre>`
    inPre: boolean;
};

const htmlParser = unified().use(rehypeParse).freeze();

function getTextContent(node: Element["children"][number]): string {
    if (node.type === "text") {
        return node.value;
    }
    if (node.type === "element") {
        return node.children.map(getTextContent).join("");
    }
    return "";
}

function mapNodeType(node: HastNode, { inRawText, inPre }: Ancestors): string {
    if (inRawText) {
        return "CodeBlock";
    }
    if (node.type === "element") {
        const { tagName } = node;
        if (tagName === "code") {
            return inPre ? "CodeBlock" : tagNameToType.code;
        }
        // p => Paragraph...
        // other case, return original tagName
        return Object.hasOwn(tagNameToType, tagName) ? tagNameToType[tagName as keyof typeof tagNameToType] : tagName;
    }
    // text => Str
    // The other node is original node.type because it is not defined in textlint's AST
    // Almost rule should not handle this node.
    // https://github.com/textlint/textlint-plugin-html/issues/19
    return Object.hasOwn(nodeTypes, node.type) ? nodeTypes[node.type as keyof typeof nodeTypes] : node.type;
}

/**
 * Get the properties that TxtAST defines for the type, such as `url` of Link
 */
function getTxtProperties(type: string, { tagName, properties }: Element): Record<string, unknown> {
    switch (type) {
        case "Link":
            return {
                ...(properties.href !== undefined && { url: properties.href }),
                ...(properties.title !== undefined && { title: properties.title })
            };
        case "Image":
            return {
                ...(properties.alt !== undefined && { alt: properties.alt }),
                ...(properties.title !== undefined && { title: properties.title }),
                ...(properties.src !== undefined && { url: properties.src })
            };
        case "Header":
            // h1 => 1
            return { depth: Number(tagName.slice(1)) as TxtHeaderNode["depth"] };
        case "List":
            return { ordered: tagName === "ol" };
        default:
            return {};
    }
}

/**
 * Convert a hast node and its descendants to TxtNodes in place, and return the span of the node in the source.
 * A span always includes the spans of the children, because TxtAST requires a child to be inside of its parent.
 *
 * The position from the parser is not enough:
 * - An element without a tag in the source, such as an omitted `<tbody>`, has no position.
 *   Its span is the span of its children. It is empty if there are no children.
 * - The text after `</body>` is a child of `<body>`, but it is outside of the position of `<body>`.
 */
function convertNode(node: HastNode, ancestors: Ancestors, previousEnd: Point, context: Context): Span {
    const type = mapNodeType(node, ancestors);
    const txtProperties = node.type === "element" ? getTxtProperties(type, node) : {};
    const isCode = node.type === "element" && node.tagName === "code";
    // Code nodes are leaves. Keep highlighted text in value and skip the HTML subtree.
    const codeValue = isCode ? getTextContent(node) : undefined;

    let start = node.position?.start;
    let end = node.position?.end;
    const tagName = node.type === "element" ? node.tagName : undefined;
    const childAncestors = {
        inRawText: tagName === "script" || tagName === "style",
        inPre: ancestors.inPre || tagName === "pre"
    };
    if ("children" in node) {
        let cursor = start ?? previousEnd;
        for (const child of node.children) {
            const childSpan = convertNode(child, childAncestors, cursor, context);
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
        convertNode(node.content, { inRawText: false, inPre: childAncestors.inPre }, start ?? previousEnd, context);
    }
    const span = { start: start ?? previousEnd, end: end ?? previousEnd };

    if (context.isDebug) {
        Object.defineProperty(node, "_debug_type", { value: node.type });
    }
    if (isCode) {
        delete (node as Partial<Element>).children;
        Object.assign(node, { value: codeValue });
    }
    Object.assign(node, { type, ...toTxtPosition(span, context.html), ...txtProperties });
    return span;
}

/**
 * The line of TxtNode starts with 1, and the column starts with 0.
 * The line and the column of hast start with 1.
 */
function toTxtPosition({ start, end }: Span, html: string) {
    return {
        loc: {
            start: { line: start.line, column: start.column - 1 },
            end: { line: end.line, column: end.column - 1 }
        },
        range: [start.offset!, end.offset!],
        raw: html.slice(start.offset!, end.offset!)
    };
}

function getEndPoint(html: string): Point {
    const lines = html.split(/\r\n|[\r\n]/);
    return { line: lines.length, column: lines[lines.length - 1].length + 1, offset: html.length };
}

export type ParseOptions = {
    debug: boolean;
}

export function parse(html: string, options?: ParseOptions) {
    const isDebug = process.env.DEBUG?.startsWith("textlint:html") ?? options?.debug ?? false;
    const root = htmlParser.parse(html);
    const start = { line: 1, column: 1, offset: 0 };
    convertNode(root, { inRawText: false, inPre: false }, start, { html, isDebug });
    // The root is the whole source.
    // The parser does not give a position to the root if the document has only whitespace.
    return Object.assign(root as unknown as TxtParentNode, toTxtPosition({ start, end: getEndPoint(html) }, html));
}
