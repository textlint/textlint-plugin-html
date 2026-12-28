// LICENSE : MIT
"use strict";
import assert from "assert";
import { describe, it } from "vitest";
import * as fc from "fast-check";
import { test as testTxtAST } from "@textlint/ast-tester";
import { ASTNodeTypes } from "@textlint/ast-node-types";
import { parse } from "../src/html-to-ast.js";
import { tagNameToType } from "../src/mapping.js";

const lineEnding = fc.constantFrom("\n", "\r\n", "\r");

/**
 * Broken HTML: tags without a pair, in any order
 */
const brokenHtml = fc.array(fc.oneof(
    fc.constantFrom(
        "html", "head", "body", "p", "div", "table", "tbody", "tr", "td", "ul", "li", "a", "b", "code", "pre",
        "script", "style", "template", "svg", "select", "option", "textarea", "br", "input", "h1"
    ).chain(tagName => fc.constantFrom(`<${tagName}>`, `</${tagName}>`, `<${tagName} type="text">`, `<${tagName}/>`)),
    fc.constantFrom("<!-- comment -->", "<!doctype html>", "&amp;", "&lt;", "<", ">", "&", "\u2028", "\ufeff", "日本語", "😀"),
    lineEnding,
    fc.string({ unit: "binary" })
), { maxLength: 20 }).map(parts => parts.join(""));

/**
 * Well-formed HTML with the TxtAST that it should be converted to
 */
type Expected = { type: string; raw: string; value?: string; children?: Expected[] };
const text: fc.Arbitrary<Expected> = fc.array(
    fc.oneof(
        fc.constantFrom("a", "text", " ", "日本語", "😀", "。", "\u2028").map(value => ({ raw: value, value })),
        fc.constantFrom(
            { raw: "&amp;", value: "&" },
            { raw: "&lt;", value: "<" },
            { raw: "\n", value: "\n" }
        )
    ),
    { minLength: 1, maxLength: 5 }
).map(parts => ({
    type: "Str",
    raw: parts.map(({ raw }) => raw).join(""),
    value: parts.map(({ value }) => value).join("")
}));
const comment: fc.Arbitrary<Expected> = fc.constantFrom("", " comment ", "コメント").map(value => ({
    type: "Comment",
    raw: `<!--${value}-->`,
    value
}));
const element = (tagName: string, children: fc.Arbitrary<Expected[]>): fc.Arbitrary<Expected> => {
    return fc.tuple(fc.constantFrom("", " class=\"a\"", " type=\"text\"", " title='<p>'"), children).map(([attributes, children]) => ({
        type: tagName in tagNameToType ? tagNameToType[tagName as keyof typeof tagNameToType] : tagName,
        raw: `<${tagName}${attributes}>${children.map(({ raw }) => raw).join("")}</${tagName}>`,
        children
    }));
};
// Adjacent texts are one node
const mergeTexts = (nodes: Expected[]) => nodes.reduce<Expected[]>((merged, node) => {
    const last = merged.at(-1);
    if (last?.type === "Str" && node.type === "Str") {
        merged[merged.length - 1] = { type: "Str", raw: last.raw + node.raw, value: last.value! + node.value! };
    } else {
        merged.push(node);
    }
    return merged;
}, []);
const elements = (tagNames: string[], children: fc.Arbitrary<Expected[]>) => {
    return fc.oneof(...tagNames.map(tagName => element(tagName, children)));
};
const { blocks } = fc.letrec<{ inlines: Expected[]; blocks: Expected[] }>(tie => ({
    inlines: fc.array(fc.oneof(
        { maxDepth: 3, withCrossShrink: true },
        text,
        comment,
        elements(["em", "strong", "del", "q", "span"], tie("inlines"))
    ), { maxLength: 4 }).map(mergeTexts),
    blocks: fc.array(fc.oneof(
        { maxDepth: 3, withCrossShrink: true },
        elements(["p", "h1", "h2"], tie("inlines")),
        comment,
        elements(["div", "blockquote", "section"], tie("blocks")),
        elements(["ul", "ol"], fc.array(element("li", tie("blocks")), { maxLength: 3 })),
        element("table", fc.array(
            element("tbody", fc.array(
                element("tr", fc.array(elements(["td", "th"], tie("inlines")), { maxLength: 3 })),
                { maxLength: 3 }
            )),
            { maxLength: 2 }
        ))
    ), { maxLength: 4 })
}));

const visit = (node: any, callback: (node: any) => void) => {
    callback(node);
    [...(node.children ?? []), ...(node.content ? [node.content] : [])].forEach(child => visit(child, callback));
};
const toExpected = ({ type, raw, value, children }: any): Expected => ({
    type,
    raw,
    ...(value !== undefined && { value }),
    ...(children && { children: children.map(toExpected) })
});

describe("html-to-ast property", function () {
    // `@textlint/ast-tester` does not accept every AST of broken HTML.
    // The parser moves nodes, such as the text directly in `<table>`, so siblings can be out of the source order.
    it("should give each node the position in the source for any HTML", async function () {
        const positionOf = (html: string, offset: number) => {
            const lines = html.slice(0, offset).split(/\r\n|[\r\n]/);
            return { line: lines.length, column: lines[lines.length - 1].length };
        };
        await fc.assert(fc.property(brokenHtml, html => {
            const ast = parse(html);
            assert.strictEqual(ast.raw, html);
            visit(ast, node => {
                const [start, end] = node.range;
                assert(0 <= start && start <= end && end <= html.length);
                assert.strictEqual(node.raw, html.slice(start, end));
                assert.deepStrictEqual(node.loc, { start: positionOf(html, start), end: positionOf(html, end) });
                for (const child of node.children ?? []) {
                    assert(start <= child.range[0] && child.range[1] <= end, "a child should be inside of its parent");
                }
            });
        }), { numRuns: 2000 });
    });
    it("should use only the node types of TxtAST for the types that start with an uppercase letter", async function () {
        const nodeTypes = new Set<string>(Object.values(ASTNodeTypes));
        await fc.assert(fc.property(brokenHtml, html => {
            visit(parse(html), ({ type }) => {
                assert(!/^[A-Z]/.test(type) || nodeTypes.has(type), type);
            });
        }), { numRuns: 1000 });
    });
    it("should keep the structure and the text of well-formed HTML", async function () {
        await fc.assert(fc.property(blocks, expected => {
            const source = expected.map(({ raw }) => raw).join("");
            const ast: any = parse(`<!doctype html><html><head></head><body>${source}</body></html>`);
            const body = ast.children[1].children[1];
            assert.deepStrictEqual(body.children.map(toExpected), expected);
            testTxtAST({ ...ast });
        }), { numRuns: 1000 });
    });
});
