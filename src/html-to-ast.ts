// LICENSE : MIT
import type { TxtHeaderNode, TxtParentNode } from "@textlint/ast-node-types";
import { unified } from "unified";
import rehypeParse from "rehype-parse";
import type { Element, Root, RootContent } from "hast";
import { blockTagNames, inlineNodeTypes, nodeTypes, tagNameToType, type TagNames } from "./mapping.js";

type HastNode = Root | RootContent;
// The offsets in the source
type Span = { start: number; end: number };
type Context = {
    html: string;
    lineStarts: number[];
    isDebug: boolean;
    tagNames: TagNames;
};
type Ancestors = {
    // The node is a child of `<script>` or `<style>`
    inRawText: boolean;
    // The node is in `<pre>`
    inPre: boolean;
};

const htmlParser = unified().use(rehypeParse).freeze();

function getTextContent(node: RootContent): string {
    if (node.type === "text") {
        return node.value;
    }
    if (node.type === "element") {
        // The nodes in `<template>` are not in `children`
        return [...node.children, ...(node.content?.children ?? [])].map(child => getTextContent(child)).join("");
    }
    return "";
}

function hasOwnText(element: Element): boolean {
    return element.children.some(child => child.type === "text" && child.value.trim() !== "");
}

function isBlockElement(element: Element, tagNames: TagNames): boolean {
    const { tagName } = element;
    if (blockTagNames.has(tagName)) {
        return true;
    }
    // `tagNames` can make a custom element a block
    if (!Object.hasOwn(tagNames, tagName) || inlineNodeTypes.has(tagNames[tagName])) {
        return false;
    }
    // An element without its own text does not become a paragraph
    return tagNames[tagName] !== "Paragraph" || hasOwnText(element);
}

function hasBlockElement(element: Element, tagNames: TagNames): boolean {
    return element.children.some(child => {
        return child.type === "element" && (isBlockElement(child, tagNames) || hasBlockElement(child, tagNames));
    });
}

/**
 * Get the type that the `tagNames` option gives to the element
 */
function getCustomType(element: Element, tagNames: TagNames) {
    if (!Object.hasOwn(tagNames, element.tagName)) {
        return;
    }
    const customType = tagNames[element.tagName];
    // A layout element such as `<div><div>text</div></div>` is not a paragraph, but the inner one is.
    // A list of links or icons such as `<div><a>Edit</a> <a>History</a></div>` is not a paragraph either.
    if (customType === "Paragraph" && (!hasOwnText(element) || hasBlockElement(element, tagNames))) {
        return;
    }
    return customType;
}

function mapNodeType(node: HastNode, { inRawText, inPre }: Ancestors, tagNames: TagNames): string {
    if (inRawText) {
        return "CodeBlock";
    }
    if (node.type === "element") {
        const customType = getCustomType(node, tagNames);
        if (customType) {
            return customType;
        }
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
function convertNode(node: HastNode, ancestors: Ancestors, previousEnd: number, context: Context): Span {
    const type = mapNodeType(node, ancestors, context.tagNames);
    const txtProperties = node.type === "element" ? getTxtProperties(type, node) : {};
    const isCode = node.type === "element" && (type === "Code" || type === "CodeBlock");
    // Code nodes are leaves. Keep highlighted text in value and skip the HTML subtree.
    const codeValue = isCode ? getTextContent(node) : undefined;

    let start = node.position?.start.offset;
    let end = node.position?.end.offset;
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
            start = Math.min(start ?? childSpan.start, childSpan.start);
            end = Math.max(end ?? childSpan.end, childSpan.end);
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
    if (node.type === "element" && "type" in node.properties) {
        // textlint visits every enumerable object that has `type` as a node.
        // `properties` of `<input type="text">` is not a node.
        Object.defineProperty(node, "properties", { enumerable: false });
    }
    if (isCode) {
        delete (node as Partial<Element>).children;
        delete (node as Partial<Element>).content;
        Object.assign(node, { value: codeValue });
    }
    Object.assign(node, { type, ...toTxtPosition(span, context), ...txtProperties });
    return span;
}

/**
 * Get the offset of the start of each line.
 * A line ends with LF, CR, or CRLF.
 */
function getLineStarts(html: string): number[] {
    return [0, ...Array.from(html.matchAll(/\r\n|[\r\n]/g), match => match.index + match[0].length)];
}

/**
 * The line starts with 1, and the column starts with 0.
 */
function toLineAndColumn(offset: number, lineStarts: number[]) {
    // Find the last line that starts at or before the offset
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        if (lineStarts[middle] <= offset) {
            low = middle;
        } else {
            high = middle - 1;
        }
    }
    return { line: low + 1, column: offset - lineStarts[low] };
}

/**
 * `line` and `column` of the parser are not used, because they are wrong after some texts such as `&\n`.
 */
function toTxtPosition({ start, end }: Span, { html, lineStarts }: Context) {
    return {
        loc: {
            start: toLineAndColumn(start, lineStarts),
            end: toLineAndColumn(end, lineStarts)
        },
        range: [start, end],
        raw: html.slice(start, end)
    };
}

export type ParseOptions = {
    debug?: boolean;
    tagNames?: TagNames;
}

export function parse(html: string, options?: ParseOptions) {
    const isDebug = process.env.DEBUG?.startsWith("textlint:html") ?? options?.debug ?? false;
    const root = htmlParser.parse(html);
    const context = { html, lineStarts: getLineStarts(html), isDebug, tagNames: options?.tagNames ?? {} };
    convertNode(root, { inRawText: false, inPre: false }, 0, context);
    // The root is the whole source.
    // The parser does not give a position to the root if the document has only whitespace.
    return Object.assign(root as unknown as TxtParentNode, toTxtPosition({ start: 0, end: html.length }, context));
}
