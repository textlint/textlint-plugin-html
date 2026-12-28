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
