// LICENSE : MIT
"use strict";
export const tagNameToType = {
    "p": "Paragraph",
    "ul": "List",
    "ol": "List",
    "li": "ListItem",
    "q": "BlockQuote",
    "blockquote": "BlockQuote",
    "code": "Code",
    "hr": "HorizontalRule",
    "br": "Break",
    "em": "Emphasis",
    "strong": "Strong",
    "del": "Delete",
    "a": "Link",
    "img": "Image",
    "table": "Table",
    "tr": "TableRow",
    "th": "TableCell",
    "td": "TableCell",
    "h1": "Header",
    "h2": "Header",
    "h3": "Header",
    "h4": "Header",
    "h5": "Header",
    "h6": "Header",
} as const;

export const nodeTypes = {
    "root": "Document",
    "comment": "Comment",
    'text': 'Str',
} as const;

/**
 * The node types that the `tagNames` option accepts.
 * The other types need the properties of a specific element, such as `depth` of `Header` and `url` of `Link`.
 */
export const customizableNodeTypes = [
    "Paragraph",
    "BlockQuote",
    "List",
    "ListItem",
    "Table",
    "TableRow",
    "TableCell",
    "Emphasis",
    "Strong",
    "Delete",
    "Code",
    "CodeBlock"
] as const;
export type CustomizableNodeType = typeof customizableNodeTypes[number];
export type TagNames = { [tagName: string]: CustomizableNodeType };

/**
 * The node types that are inline in `customizableNodeTypes`. The others are blocks.
 */
export const inlineNodeTypes: ReadonlySet<string> = new Set(["Emphasis", "Strong", "Delete", "Code"]);

/**
 * The elements that separate text into blocks.
 * An element that has one of them is a container, not a paragraph.
 */
export const blockTagNames: ReadonlySet<string> = new Set([
    "address", "article", "aside", "blockquote", "center", "details", "dialog", "dd", "div", "dl", "dt",
    "fieldset", "figcaption", "figure", "footer", "form", "h1", "h2", "h3", "h4", "h5", "h6", "header",
    "hgroup", "hr", "li", "main", "menu", "nav", "ol", "p", "pre", "search", "section", "summary", "table", "ul"
]);
