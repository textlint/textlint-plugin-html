// LICENSE : MIT
"use strict";
import assert from "assert";
import { describe, it } from "vitest";
import HTMLPlugin from "../src/index.js"
import { parse } from "../src/html-to-ast.js";
import { tagNameToType } from "../src/mapping.js";
import { ASTNodeTypes } from "@textlint/ast-node-types";
import { test as testTxtAST } from "@textlint/ast-tester";
import { TextlintKernel } from "@textlint/kernel"
import path from "path";
import { moduleInterop } from "@textlint/module-interop";
import fs from "fs";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const getBodyNode = (ast: ReturnType<typeof parse>) => {
    const html = ast.children.find(node => {
        // @ts-expect-error: html is custom type
        return node.type === "html";
    });
    if (!html) {
        throw new Error("Not found html node");
    }
    // @ts-expect-error: html is custom type
    const body = html.children.find(node => {
        return node.type === "body";
    });
    if (!body) {
        throw new Error("Not found body node");
    }
    return body
}
describe("HTMLProcessor-test", function () {
    describe("#parse", function () {
        it("should return AST", function () {
            const result = parse(`<div><p><span>aaaa</span></p></div>`);
            assert(result.type === "Document");
        });
        it("should map type to TxtNode's type", function () {
            function createTag(tagName: string) {
                // The parser ignores a row and a cell outside of a table
                if (tagName === "tr") {
                    return "<table><tbody><tr></tr></tbody></table>";
                }
                if (tagName === "th" || tagName === "td") {
                    return `<table><tbody><tr><${tagName}></${tagName}></tr></tbody></table>`;
                }
                return `<${tagName}></${tagName}>`;
            }

            function findByTagName(node: any, tagName: string): any {
                if (node.tagName === tagName) {
                    return node;
                }
                for (const child of node.children ?? []) {
                    const found = findByTagName(child, tagName);
                    if (found) {
                        return found;
                    }
                }
            }

            function testMap(typeMap: { [key: string]: string }) {
                Object.keys(typeMap).forEach(tagName => {
                    const result = parse(`<!DOCTYPE html><html lang="en"><head><title>test</title></head><body>${createTag(tagName)}</body></html>`);
                    assert(result.type === "Document");
                    const node = findByTagName(getBodyNode(result), tagName);
                    const expectedType = typeMap[tagName];
                    assert.strictEqual(node.type, expectedType);
                });
            }

            testMap(tagNameToType);
        });
        it("should map only to the node types of TxtAST", function () {
            const nodeTypes = new Set<string>(Object.values(ASTNodeTypes));
            Object.values(tagNameToType).forEach(type => {
                assert(nodeTypes.has(type), `${type} is not a node type of TxtAST`);
            });
        });
        it("should convert a table to Table, TableRow, and TableCell", function () {
            const row = "<tr><td>a</td><td>b</td></tr>";
            const ast = parse(`<table><thead><tr><th>A</th><th>B</th></tr></thead><tbody>${row}</tbody></table>`);
            const [table] = getBodyNode(ast).children;
            const [thead, tbody] = table.children;
            const [headerRow] = thead.children;
            const [bodyRow] = tbody.children;

            assert.strictEqual(table.type, "Table");
            assert.strictEqual(thead.type, "thead");
            assert.strictEqual(tbody.type, "tbody");
            assert.strictEqual(headerRow.type, "TableRow");
            assert.deepStrictEqual(headerRow.children.map((node: any) => node.type), ["TableCell", "TableCell"]);
            assert.strictEqual(bodyRow.type, "TableRow");
            assert.strictEqual(bodyRow.raw, row);
            assert.deepStrictEqual(bodyRow.children.map((node: any) => node.type), ["TableCell", "TableCell"]);
            testTxtAST({ ...ast });
        });
        it("should collect highlighted inline code into a Code text node", function () {
            const raw = "<code><span>width</span> &lt; <!-- comment -->100</code>";
            const prefix = "<p>Check whether ";
            const [paragraph] = getBodyNode(parse(`${prefix}${raw}.</p>`)).children;
            const code = paragraph.children[1];

            assert.strictEqual(code.type, "Code");
            assert.strictEqual(code.value, "width < 100");
            assert.strictEqual(code.raw, raw);
            assert.deepStrictEqual(code.range, [prefix.length, prefix.length + raw.length]);
            assert(!("children" in code));
        });
        it("should collect nested code in pre and preserve the surrounding text", function () {
            const label = "Command: ";
            const prefix = `<pre>${label}<span>`;
            const raw = "<code>echo &quot;ready&quot;\necho done</code>";
            const [pre] = getBodyNode(parse(`${prefix}${raw}</span></pre>`)).children;
            const [text, span] = pre.children;
            const [code] = span.children;

            assert.strictEqual(text.type, "Str");
            assert.strictEqual(text.value, label);
            assert.strictEqual(code.type, "CodeBlock");
            assert.strictEqual(code.value, 'echo "ready"\necho done');
            assert.strictEqual(code.raw, raw);
            assert.deepStrictEqual(code.range, [prefix.length, prefix.length + raw.length]);
            assert(!("children" in code));
        });
        it("should preserve preformatted text without code", function () {
            const formattedText = "Property  Value\nheight    auto";
            const [pre] = getBodyNode(parse(`<pre>${formattedText}</pre>`)).children;
            const [text] = pre.children;

            assert.strictEqual(pre.type, "pre");
            assert.strictEqual(text.type, "Str");
            assert.strictEqual(text.value, formattedText);
        });
        it("should give an omitted tbody the range of its rows", function () {
            const row = "<tr><td>cell</td></tr>";
            const prefix = "<table>\n";
            const ast = parse(`${prefix}${row}\n</table>`);
            const [table] = getBodyNode(ast).children;
            const [text, tbody] = table.children;

            assert.deepStrictEqual(text.range, ["<table>".length, prefix.length]);
            assert.strictEqual(tbody.type, "tbody");
            assert.strictEqual(tbody.raw, `${row}\n`);
            assert.deepStrictEqual(tbody.range, [prefix.length, prefix.length + row.length + 1]);
            testTxtAST({ ...ast });
        });
        it("should include the text after the closing tag in the range of body", function () {
            const ast = parse("<html><head></head><body><p>text</p></body>\n</html>\n");
            const body = getBodyNode(ast);

            assert.strictEqual(body.raw, "<body><p>text</p></body>\n</html>\n");
            testTxtAST({ ...ast });
        });
        it("should give an empty range to an omitted element without children", function () {
            const ast = parse("<!doctype html><p>text</p>");
            const html = ast.children[1] as any;
            const [head, body] = html.children;

            assert.deepStrictEqual(head.range, [15, 15]);
            assert.strictEqual(body.raw, "<p>text</p>");
            testTxtAST({ ...ast });
        });
        it("should keep the attributes of an element as they are", function () {
            const [input] = getBodyNode(parse(`<input type="text">`)).children;
            assert.deepStrictEqual(input.properties, { type: "text" });
        });
        it("should count the line ending after an ampersand once", function () {
            const [, paragraph] = getBodyNode(parse("a &\n<p>text</p>")).children;
            assert.strictEqual(paragraph.raw, "<p>text</p>");
            assert.deepStrictEqual(paragraph.loc.start, { line: 2, column: 0 });
        });
        it("should not count U+2028 as a line ending", function () {
            const [, paragraph] = getBodyNode(parse("a\u2028b\n<p>text</p>")).children;
            assert.strictEqual(paragraph.raw, "<p>text</p>");
            assert.deepStrictEqual(paragraph.range, [4, 15]);
            assert.deepStrictEqual(paragraph.loc.start, { line: 2, column: 0 });
        });
        it("should use the tag name as the type even if it is a property name of Object", function () {
            const [element] = getBodyNode(parse("<constructor>text</constructor>")).children;
            assert.strictEqual(element.type, "constructor");
        });
        it("should return a valid AST for an empty document", function () {
            testTxtAST({ ...parse("") });
        });
        it("should give the range of the whole source to a document of whitespace", function () {
            const source = " \n\t ";
            const ast = parse(source);

            assert.strictEqual(ast.raw, source);
            assert.deepStrictEqual(ast.range, [0, source.length]);
            assert.deepStrictEqual(ast.loc.end, { line: 2, column: 2 });
            testTxtAST({ ...ast });
        });
        it("should give each node in a template its own range", function () {
            const ast = parse("<body><template><p>one</p><p>two</p></template></body>");
            const [template] = getBodyNode(ast).children;
            const paragraphs = template.content.children;

            assert.deepStrictEqual(paragraphs.map((node: any) => node.raw), ["<p>one</p>", "<p>two</p>"]);
            assert.deepStrictEqual(paragraphs.map((node: any) => node.children[0].raw), ["one", "two"]);
        });
    });
    describe("HTMLPlugin", function () {
        describe("when target file is a HTML", function () {
            it("should report block and inline code through their respective rule handlers", async function () {
                const blockPrefix = "<pre>";
                const block = "<code>height: auto;</code>";
                const inlinePrefix = `${blockPrefix}${block}</pre><p>Set the height to `;
                const inline = "<code>auto</code>";
                const source = `${inlinePrefix}${inline}.</p>`;
                const result = await new TextlintKernel().lintText(source, {
                    ext: ".html",
                    plugins: [{ pluginId: "html", plugin: HTMLPlugin }],
                    rules: [{
                        ruleId: "report-code",
                        rule: ({ Syntax, getSource, report, RuleError }) => ({
                            [Syntax.CodeBlock](node) {
                                report(node, new RuleError(`CodeBlock: ${getSource(node)}`));
                            },
                            [Syntax.Code](node) {
                                report(node, new RuleError(`Code: ${getSource(node)}`));
                            }
                        })
                    }]
                });

                assert.deepStrictEqual(result.messages.map(({ index, message }) => [index, message]), [
                    [blockPrefix.length, `CodeBlock: ${block}`],
                    [inlinePrefix.length, `Code: ${inline}`]
                ]);
            });
            it("should not treat the attributes of an element as a node", async function () {
                const code = "<code>text</code>";
                const result = await new TextlintKernel().lintText(`<input type="Code"><script type="Code"></script>${code}`, {
                    ext: ".html",
                    plugins: [{ pluginId: "html", plugin: HTMLPlugin }],
                    rules: [{
                        ruleId: "report-code",
                        rule: ({ Syntax, getSource, report, RuleError }) => ({
                            [Syntax.Code](node) {
                                report(node, new RuleError(getSource(node)));
                            }
                        })
                    }]
                });
                assert.deepStrictEqual(result.messages.map(({ message }) => message), [code]);
            });
            it("should report error", async function () {
                const textlint = new TextlintKernel()
                const plugin = {
                    pluginId: "html",
                    plugin: HTMLPlugin,
                };
                const rule = {
                    ruleId: "no-todo",
                    // @ts-ignore
                    rule: moduleInterop((await import("textlint-rule-no-todo")).default)
                };
                const options = {
                    plugins: [plugin],
                    rules: [rule]
                };
                const fixturePath = path.join(__dirname, "/fixtures/test.html");
                return textlint.lintText(fs.readFileSync(fixturePath, "utf-8"), {
                    ...options,
                    ext: path.extname(fixturePath),
                    filePath: fixturePath
                }).then(results => {
                    assert(results.messages.length > 0);
                    assert(results.filePath === fixturePath);
                });
            });
        });
        describe("support file extensions", function () {
            it("support {.html, .htm}", async function () {
                const textlint = new TextlintKernel()
                const plugin = {
                    pluginId: "html",
                    plugin: HTMLPlugin,
                };
                const rule = {
                    ruleId: "no-todo",
                    // @ts-ignore
                    rule: moduleInterop((await import("textlint-rule-no-todo")).default)
                };
                const options = {
                    plugins: [plugin],
                    rules: [rule]
                }
                const fixturePathList = [
                    path.join(__dirname, "/fixtures/test.html"),
                    path.join(__dirname, "/fixtures/test.htm")
                ];
                const promises = fixturePathList.map((filePath) => {
                    return textlint.lintText(fs.readFileSync(filePath, "utf-8"), {
                        ...options,
                        ext: path.extname(filePath),
                        filePath
                    }).then(results => {
                        assert(results.messages.length > 0);
                        assert(results.filePath === filePath);
                    });
                });
                return Promise.all(promises);
            });
        });
        describe("when tagNames option is specified", function () {
            const lintParagraphs = async (source: string, tagNames?: object) => {
                const result = await new TextlintKernel().lintText(source, {
                    ext: ".html",
                    plugins: [{ pluginId: "html", plugin: HTMLPlugin, options: { tagNames } }],
                    rules: [{
                        ruleId: "report-paragraph",
                        rule: ({ Syntax, getSource, report, RuleError }) => ({
                            [Syntax.Paragraph](node) {
                                report(node, new RuleError(getSource(node)));
                            }
                        })
                    }]
                });
                return result.messages.map(({ message }) => message);
            };
            it("should treat only the elements with their own text and without a block as Paragraph", async function () {
                const text = "<div>a <b>b</b> c</div>";
                const source = `<div id="layout">${text}<div><p>d</p></div><div><a>e</a> <a>f</a></div></div>`;

                assert.deepStrictEqual(await lintParagraphs(source), ["<p>d</p>"]);
                assert.deepStrictEqual(await lintParagraphs(source, { div: "Paragraph" }), [text, "<p>d</p>"]);
            });
            it("should support custom elements", async function () {
                const note = "<my-note>a <my-icon>b</my-icon></my-note>";
                const source = `${note}<div>c ${note}</div>`;

                assert.deepStrictEqual(await lintParagraphs(source), []);
                assert.deepStrictEqual(await lintParagraphs(source, { "my-note": "Paragraph" }), [note, note]);
                // <div> has a block, because <my-note> is a paragraph
                assert.deepStrictEqual(await lintParagraphs(source, { "my-note": "Paragraph", div: "Paragraph" }), [note, note]);
            });
            it("should not treat a child as a block if it does not become Paragraph", async function () {
                const source = "<div>a <my-note><em>b</em></my-note></div>";
                assert.deepStrictEqual(await lintParagraphs(source, { "my-note": "Paragraph", div: "Paragraph" }), [source]);
            });
            it("should collect the text of a template that is mapped to CodeBlock", function () {
                const [template] = getBodyNode(parse("<body><template><p>a <b>b</b></p></template></body>", {
                    tagNames: { template: "CodeBlock" }
                })).children;
                assert.strictEqual(template.type, "CodeBlock");
                assert.strictEqual(template.value, "a b");
                assert(!("children" in template));
                assert(!("content" in template));
            });
            it("should use the default mapping for an element that can not be Paragraph", function () {
                const [text, blocks] = getBodyNode(parse("<blockquote>a</blockquote><blockquote><p>b</p></blockquote>", {
                    tagNames: { blockquote: "Paragraph" }
                })).children;
                assert.strictEqual(text.type, "Paragraph");
                assert.strictEqual(blocks.type, "BlockQuote");
            });
            it("should work with the extensions option", async function () {
                const lint = async (ext: string) => {
                    const result = await new TextlintKernel().lintText("<div>text</div>", {
                        ext,
                        plugins: [{
                            pluginId: "html",
                            plugin: HTMLPlugin,
                            options: { extensions: [".custom"], tagNames: { div: "Paragraph" } }
                        }],
                        rules: [{
                            ruleId: "report-paragraph",
                            rule: ({ Syntax, getSource, report, RuleError }) => ({
                                [Syntax.Paragraph](node) {
                                    report(node, new RuleError(getSource(node)));
                                }
                            })
                        }]
                    });
                    return result.messages.map(({ message }) => message);
                };
                assert.deepStrictEqual(await lint(".custom"), ["<div>text</div>"]);
                assert.deepStrictEqual(await lint(".html"), ["<div>text</div>"]);
            });
            it("should override the default mapping", function () {
                const [quote] = getBodyNode(parse("<q>text</q>", { tagNames: { q: "Emphasis" } })).children;
                assert.strictEqual(quote.type, "Emphasis");
            });
            it("should collect the text of an element that is mapped to Code", function () {
                const [kbd] = getBodyNode(parse("<kbd>Ctrl+<b>C</b></kbd>", { tagNames: { kbd: "Code" } })).children;
                assert.strictEqual(kbd.type, "Code");
                assert.strictEqual(kbd.value, "Ctrl+C");
                assert(!("children" in kbd));
            });
            it("should throw an error for an unknown node type", function () {
                assert.throws(() => new HTMLPlugin.Processor({ tagNames: { div: "paragraph" } }), /tagNames\["div"\]/);
            });
        });
        describe("when extensions option is specified", function () {
            it("should report error", async function () {
                const textlint = new TextlintKernel()
                const plugin = {
                    pluginId: "html",
                    plugin: HTMLPlugin,
                    options: {
                        extensions: [".custom"]
                    }
                };
                const rule = {
                    ruleId: "no-todo",
                    // @ts-ignore
                    rule: moduleInterop((await import("textlint-rule-no-todo")).default)
                };
                const options = {
                    plugins: [plugin],
                    rules: [rule]
                }
                const filePath = path.join(__dirname, "/fixtures/test.custom")
                return textlint.lintText(fs.readFileSync(filePath, "utf-8"), {
                    ...options,
                    ext: path.extname(filePath),
                    filePath
                }).then(results => {
                    assert(results.messages.length > 0);
                    assert(results.filePath === filePath);
                });
            });
        });
    });
});
